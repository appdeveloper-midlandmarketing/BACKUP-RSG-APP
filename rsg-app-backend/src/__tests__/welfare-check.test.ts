import request from 'supertest';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import app from '../app';
import { prisma } from '../config/prisma';
import { Role, UserStatus, CheckType } from '@prisma/client';
import { welfareCheckService } from '../plugins/welfare-check/welfare-check.service';

describe('Welfare Check Timing & Cycle Verification', () => {
  const uniqueSuffix = Date.now();
  const managerEmail = `wc-manager-${uniqueSuffix}@region.com`;
  const guardEmail = `wc-guard-${uniqueSuffix}@region.com`;
  const password = 'Password123!';

  let managerToken: string;
  let guardToken: string;
  let branchId: string;
  let shiftId: string;
  let guardId: string;
  let attendanceId: string;

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(password, 10);

    const branch = await prisma.branch.create({
      data: {
        name: `Welfare Test Branch ${uniqueSuffix}`,
        address: '100 Test Street, London',
        lat: 51.5074,
        lng: -0.1278,
        radius_m: 150,
        is_active: true,
      },
    });
    branchId = branch.id;

    await prisma.user.create({
      data: {
        name: 'Welfare Manager',
        email: managerEmail,
        password_hash: passwordHash,
        role: Role.manager,
        status: UserStatus.active,
        branch_id: branchId,
        managerial_access: true,
      },
    });

    const guard = await prisma.user.create({
      data: {
        name: 'Welfare Guard',
        email: guardEmail,
        password_hash: passwordHash,
        role: Role.employee,
        status: UserStatus.active,
        branch_id: branchId,
      },
    });
    guardId = guard.id;

    const shift = await prisma.shift.create({
      data: {
        branch_id: branchId,
        name: `Welfare Shift ${uniqueSuffix}`,
        start_time: '08:00',
        end_time: '20:00',
        check_type: CheckType.gps,
        is_active: true,
      },
    });
    shiftId = shift.id;

    const mgrLogin = await request(app)
      .post('/auth/login')
      .send({ email: managerEmail, password });
    managerToken = mgrLogin.body.data.accessToken;

    const grdLogin = await request(app)
      .post('/auth/login')
      .send({ email: guardEmail, password });
    guardToken = grdLogin.body.data.accessToken;

    // Create an active checked-in attendance session
    const attendance = await prisma.attendance.create({
      data: {
        user_id: guardId,
        shift_id: shiftId,
        check_in_at: new Date(Date.now() - 10 * 60 * 1000), // 10 mins ago
        method: 'gps',
        status: 'checked_in',
        request_id: `wc-att-${uniqueSuffix}`,
        device_time: new Date(),
      },
    });
    attendanceId = attendance.id;
  });

  afterAll(async () => {
    await prisma.alert.deleteMany({ where: { branch_id: branchId } });
    await prisma.notification.deleteMany({ where: { user_id: guardId } });
    await prisma.attendance.deleteMany({ where: { id: attendanceId } });
    await prisma.shift.deleteMany({ where: { id: shiftId } });
    await prisma.user.deleteMany({ where: { branch_id: branchId } });
    await prisma.branch.deleteMany({ where: { id: branchId } });
    await prisma.$disconnect();
  });

  it('1. Rejects invalid interval_minutes (< 5 or > 720) and accepts valid interval', async () => {
    const tooSmall = await request(app)
      .put(`/welfare-check/shifts/${shiftId}/settings`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ enabled: true, interval_minutes: 2 });
    expect(tooSmall.status).toBe(400);

    const valid = await request(app)
      .put(`/welfare-check/shifts/${shiftId}/settings`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ enabled: true, interval_minutes: 30 });
    expect(valid.status).toBe(200);
    expect(valid.body.data.enabled).toBe(true);
    expect(valid.body.data.interval_minutes).toBe(30);
  });

  it('2. Does NOT create a welfare check before check_in_at + interval_minutes', async () => {
    // check_in_at is 10 mins ago, interval is 30 mins -> not due yet
    await welfareCheckService.runWelfareCheckCycle();

    const checks = await welfareCheckService.getChecksForAttendance(attendanceId);
    expect(checks.length).toBe(0);
  });

  it('3. Creates a pending check when given interval has elapsed and clamps backdated time to give full 10m window', async () => {
    // Move check_in_at to 50 mins ago (overdue by 20 mins for a 30m interval)
    await prisma.attendance.update({
      where: { id: attendanceId },
      data: { check_in_at: new Date(Date.now() - 50 * 60 * 1000) },
    });

    await welfareCheckService.runWelfareCheckCycle();

    const checks = await welfareCheckService.getChecksForAttendance(attendanceId);
    expect(checks.length).toBe(1);
    // Must stay 'pending' (NOT immediately 'missed') with ~10 min remaining
    expect(checks[0].status).toBe('pending');

    const activeRes = await request(app)
      .get('/welfare-check/active')
      .set('Authorization', `Bearer ${guardToken}`);
    expect(activeRes.status).toBe(200);
    expect(activeRes.body.data).not.toBeNull();
    expect(activeRes.body.data.id).toBe(checks[0].id);
    expect(activeRes.body.data.remaining_seconds).toBeGreaterThan(540);
  });

  it('4. Guard can answer "I AM SAFE" within the 10-minute window and date filter finds the record', async () => {
    const activeRes = await request(app)
      .get('/welfare-check/active')
      .set('Authorization', `Bearer ${guardToken}`);
    const checkId = activeRes.body.data.id;

    const respondRes = await request(app)
      .post('/welfare-check/respond')
      .set('Authorization', `Bearer ${guardToken}`)
      .send({
        check_id: checkId,
        status: 'I AM SAFE',
        lat: 51.5074,
        lng: -0.1278,
        accuracy_m: 10,
        device_time: new Date().toISOString(),
        request_id: `wc-resp-${crypto.randomUUID()}`,
      });
    expect(respondRes.status).toBe(200);
    expect(respondRes.body.data.check.status).toBe('answered');

    // Verify YYYY-MM-DD start_date & end_date filter for today returns the record
    const todayUtc = new Date().toISOString().slice(0, 10);
    const listRes = await request(app)
      .get(`/welfare-check/records?branch_id=${branchId}&start_date=${todayUtc}&end_date=${todayUtc}`)
      .set('Authorization', `Bearer ${managerToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items.some((item: any) => item.id === checkId)).toBe(true);
  });

  it('5. Escalates to missed alert after 10 minutes without response', async () => {
    // Configure 5-minute interval and backdate previous check's scheduled_time by 20 mins
    await prisma.$executeRawUnsafe(
      `UPDATE welfare_checks SET scheduled_time = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 20 MINUTE) WHERE attendance_id = ?`,
      attendanceId
    );
    await welfareCheckService.updateShiftSettings(shiftId, { enabled: true, interval_minutes: 5 }, guardId);

    // Cycle creates new pending check anchored to `now`
    await welfareCheckService.runWelfareCheckCycle();
    const checksAfterCreate = await welfareCheckService.getChecksForAttendance(attendanceId);
    expect(checksAfterCreate.length).toBe(2);
    const secondCheck = checksAfterCreate[1];
    expect(secondCheck.status).toBe('pending');

    // Age second check by 11 minutes to trigger missed escalation
    await prisma.$executeRawUnsafe(
      `UPDATE welfare_checks SET scheduled_time = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 11 MINUTE) WHERE id = ?`,
      secondCheck.id
    );

    await welfareCheckService.runWelfareCheckCycle();
    const checksAfterExpire = await welfareCheckService.getChecksForAttendance(attendanceId);
    const updatedSecond = checksAfterExpire.find((c) => c.id === secondCheck.id);
    expect(updatedSecond?.status).toBe('missed');
    expect(updatedSecond?.alert_id).toBeTruthy();
  });
});
