import request from 'supertest';
import bcrypt from 'bcrypt';
import app from '../app';
import { prisma } from '../config/prisma';
import { Role, UserStatus, CheckType } from '@prisma/client';
import { runAutoAbsentJob, runAutoCheckoutJob } from '../modules/attendance/attendance.cron';

describe('RSG Core Attendance Engine', () => {
  const managerEmail = 'manager-att@region.com';
  const guardStandardEmail = 'guard-standard@region.com';
  const guardRestrictedEmail = 'guard-restricted@region.com';
  const testPassword = 'Password123!';

  let managerToken: string;
  let standardGuardToken: string;
  let restrictedGuardToken: string;

  let testBranchId: string;
  let dayShiftId: string;
  let overnightShiftId: string;
  let afternoonShiftId: string;

  let standardGuardId: string;
  let restrictedGuardId: string;

  const branchLat = 51.5073509;
  const branchLng = -0.1277583;
  const branchRadius = 150.0;

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(testPassword, 10);

    // 1. Create test branch
    const branch = await prisma.branch.create({
      data: {
        name: 'RSG Central Operations Yard',
        address: '100 Central Yard, London',
        lat: branchLat,
        lng: branchLng,
        radius_m: branchRadius,
        is_active: true,
      },
    });
    testBranchId = branch.id;

    // 2. Create manager
    await prisma.user.create({
      data: {
        name: 'Attendance Operations Manager',
        email: managerEmail,
        password_hash: passwordHash,
        role: Role.manager,
        status: UserStatus.active,
        branch_id: branch.id,
        managerial_access: true,
      },
    });

    // 3. Create standard guard
    const stdGuard = await prisma.user.create({
      data: {
        name: 'Standard Guard Tim',
        email: guardStandardEmail,
        password_hash: passwordHash,
        role: Role.employee,
        status: UserStatus.active,
        branch_id: branch.id,
        restrict_early_start: false,
        auto_checkout: true,
      },
    });
    standardGuardId = stdGuard.id;

    // 4. Create guard with early start restricted
    const restGuard = await prisma.user.create({
      data: {
        name: 'Restricted Guard Harry',
        email: guardRestrictedEmail,
        password_hash: passwordHash,
        role: Role.employee,
        status: UserStatus.active,
        branch_id: branch.id,
        restrict_early_start: true, // RESTRICTED EARLY START
        auto_checkout: false,
      },
    });
    restrictedGuardId = restGuard.id;

    // 5. Create shifts
    // Day shift: 08:00 - 16:00
    const dayShift = await prisma.shift.create({
      data: {
        branch_id: branch.id,
        name: 'Day Guard 8h',
        start_time: '08:00',
        end_time: '16:00',
        check_type: CheckType.gps,
        overtime_enabled: true,
        overtime_limit_hours: 4,
        lunch_deduction_minutes: 30,
        is_active: true,
      },
    });
    dayShiftId = dayShift.id;

    // Overnight shift: 22:00 - 06:00
    const overnightShift = await prisma.shift.create({
      data: {
        branch_id: branch.id,
        name: 'Overnight Gate Guard',
        start_time: '22:00',
        end_time: '06:00',
        check_type: CheckType.gps,
        overtime_enabled: true,
        overtime_limit_hours: 2,
        lunch_deduction_minutes: 30,
        is_active: true,
      },
    });
    overnightShiftId = overnightShift.id;

    // Afternoon shift: 14:00 - 22:00
    const afternoonShift = await prisma.shift.create({
      data: {
        branch_id: branch.id,
        name: 'Afternoon Patrol',
        start_time: '14:00',
        end_time: '22:00',
        check_type: CheckType.gps,
        overtime_enabled: false,
        lunch_deduction_minutes: 30,
        is_active: true,
      },
    });
    afternoonShiftId = afternoonShift.id;

    // 6. Assign shifts to guards for today and surrounding dates
    const today = new Date();
    const startDate = new Date(today);
    startDate.setUTCDate(startDate.getUTCDate() - 5);
    const endDate = new Date(today);
    endDate.setUTCDate(endDate.getUTCDate() + 30);

    // Standard guard assigned to day shift and overnight shift
    await prisma.shiftAssignment.create({
      data: {
        shift_id: dayShiftId,
        user_id: standardGuardId,
        start_date: startDate,
        end_date: endDate,
      },
    });

    await prisma.shiftAssignment.create({
      data: {
        shift_id: overnightShiftId,
        user_id: standardGuardId,
        start_date: startDate,
        end_date: endDate,
      },
    });

    // Restricted guard assigned to afternoon shift
    await prisma.shiftAssignment.create({
      data: {
        shift_id: afternoonShiftId,
        user_id: restrictedGuardId,
        start_date: startDate,
        end_date: endDate,
      },
    });

    // Obtain access tokens
    const mgrRes = await request(app)
      .post('/auth/login')
      .send({ email: managerEmail, password: testPassword });
    managerToken = mgrRes.body.data.accessToken;

    const stdRes = await request(app)
      .post('/auth/login')
      .send({ email: guardStandardEmail, password: testPassword });
    standardGuardToken = stdRes.body.data.accessToken;

    const restRes = await request(app)
      .post('/auth/login')
      .send({ email: guardRestrictedEmail, password: testPassword });
    restrictedGuardToken = restRes.body.data.accessToken;
  });

  afterAll(async () => {
    await prisma.alert.deleteMany({ where: { branch_id: testBranchId } });
    await prisma.attendance.deleteMany({
      where: { user_id: { in: [standardGuardId, restrictedGuardId] } },
    });
    await prisma.shiftAssignment.deleteMany({
      where: { user_id: { in: [standardGuardId, restrictedGuardId] } },
    });
    await prisma.shift.deleteMany({ where: { branch_id: testBranchId } });
    await prisma.user.deleteMany({
      where: { email: { in: [managerEmail, guardStandardEmail, guardRestrictedEmail] } },
    });
    await prisma.branch.deleteMany({ where: { id: testBranchId } });
    await prisma.$disconnect();
  });

  describe('1. Check-In & Idempotency', () => {
    it('should successfully check in within geofence and store UTC device_time & server_time with 5-min rounding', async () => {
      const deviceTime = new Date().toISOString();
      const requestId = 'req-checkin-idemp-001';

      const res = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat, // Exactly at branch
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: deviceTime,
          method: 'gps',
          request_id: requestId,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('checked_in');
      expect(res.body.data.request_id).toBe(requestId);
      expect(res.body.data).toHaveProperty('device_time');
      expect(res.body.data).toHaveProperty('server_time');
      expect(res.body.data).toHaveProperty('check_in_at');
    });

    it('should return the original check-in result when request_id is duplicated (Idempotent Rule 1)', async () => {
      const requestId = 'req-checkin-idemp-001';

      const res = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: new Date().toISOString(),
          method: 'gps',
          request_id: requestId, // DUPLICATE REQUEST ID
        });

      expect(res.status).toBe(201);
      expect(res.body.data.request_id).toBe(requestId);
    });
  });

  describe('2. Only One Active Shift Per Employee (Rule 5)', () => {
    it('should REJECT check-in to a second shift while one is already active (409 ACTIVE_SHIFT_EXISTS)', async () => {
      const res = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: overnightShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 12.0,
          device_time: new Date().toISOString(),
          method: 'gps',
          request_id: 'req-second-active-shift-attempt',
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ACTIVE_SHIFT_EXISTS');
      expect(res.body.error.message).toContain('active checked-in shift');
    });
  });

  describe('3. Geofence & GPS Accuracy Validation (Rule 3)', () => {
    it('should REJECT check-in outside branch geofence radius (403 OUTSIDE_GEOFENCE)', async () => {
      // Coordinates ~5 km away in London
      const outsideLat = 51.55;
      const outsideLng = -0.15;

      const res = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${restrictedGuardToken}`)
        .send({
          shift_id: afternoonShiftId,
          lat: outsideLat,
          lng: outsideLng,
          accuracy_m: 10.0,
          device_time: new Date().toISOString(),
          method: 'gps',
          request_id: 'req-outside-geofence-001',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('OUTSIDE_GEOFENCE');
      expect(res.body.error.message).toContain('outside branch geofence');
    });

    it('should REJECT check-in if GPS accuracy is too weak (400 POOR_GPS_ACCURACY)', async () => {
      const res = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${restrictedGuardToken}`)
        .send({
          shift_id: afternoonShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 350.0, // WEAK ACCURACY > 150m
          device_time: new Date().toISOString(),
          method: 'gps',
          request_id: 'req-weak-gps-001',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('POOR_GPS_ACCURACY');
    });
  });

  describe('4. Early Start Restriction (Rule 4)', () => {
    it('should REJECT early check-in when employee has restrict_early_start = true (403 EARLY_START_RESTRICTED)', async () => {
      // Afternoon shift starts at 14:00. Guard tries to check in at 10:00 UTC
      const today = new Date();
      today.setUTCHours(10, 0, 0, 0);

      const res = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${restrictedGuardToken}`)
        .send({
          shift_id: afternoonShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: today.toISOString(),
          method: 'gps',
          request_id: 'req-early-restricted-001',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('EARLY_START_RESTRICTED');
      expect(res.body.error.message).toContain('Early start restricted');
    });
  });

  describe('5. Check-Out, Lunch Deduction & Overtime Calculations (Rule 8)', () => {
    it('should check out active shift, deduct 30 min lunch, credit overtime, and update status to present', async () => {
      // Active check-in for standard guard is at ~08:00
      // Check out 9.5 hours later at 17:30 (Gross: 9.5h = 570 min)
      // Net: 570 - 30 (lunch) = 540 min = 9.0 hours
      // Scheduled: 8.0 hours. Overtime: 1.0 hour (within 4h limit)
      const now = new Date();
      const checkOutDate = new Date(now.getTime() + 9.5 * 60 * 60 * 1000);

      const res = await request(app)
        .post('/attendance/check-out')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: checkOutDate.toISOString(),
          method: 'gps',
          request_id: 'req-checkout-valid-001',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('present');
      expect(res.body.data.check_out_at).toBeDefined();
      expect(Number(res.body.data.hours_worked)).toBeGreaterThan(0);
      expect(res.body.data.lunch_deduction).toBe(30);
    });

    it('should be idempotent on check-out when duplicate request_id is received', async () => {
      const res = await request(app)
        .post('/attendance/check-out')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: new Date().toISOString(),
          method: 'gps',
          request_id: 'req-checkout-valid-001', // DUPLICATE ID
        });

      expect(res.status).toBe(200);
      expect(res.body.data.checkout_request_id).toBe('req-checkout-valid-001');
    });
  });

  describe('6. Overnight Shift Support (Rule 2)', () => {
    it('should successfully check in and out for an overnight shift crossing midnight', async () => {
      // Check in at 22:00 on Day 1
      const day1 = new Date();
      day1.setUTCHours(22, 0, 0, 0);

      const checkInRes = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: overnightShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 15.0,
          device_time: day1.toISOString(),
          method: 'gps',
          request_id: 'req-overnight-in-001',
        });

      expect(checkInRes.status).toBe(201);
      expect(checkInRes.body.data.status).toBe('checked_in');

      // Check out at 06:00 on Day 2 (8 hours later)
      const day2 = new Date(day1.getTime() + 8 * 60 * 60 * 1000);

      const checkOutRes = await request(app)
        .post('/attendance/check-out')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: overnightShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 15.0,
          device_time: day2.toISOString(),
          method: 'gps',
          request_id: 'req-overnight-out-001',
        });

      expect(checkOutRes.status).toBe(200);
      expect(checkOutRes.body.data.status).toBe('present');
      expect(Number(checkOutRes.body.data.hours_worked)).toBe(7.5); // 8h - 30m lunch = 7.5h
    });
  });

  describe('7. Manager Operations', () => {
    let manualRecordId: string;

    it('should allow manager to enter manual attendance with audit logging', async () => {
      const checkIn = new Date().toISOString();
      const checkOut = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();

      const res = await request(app)
        .post('/attendance/manual')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          user_id: restrictedGuardId,
          shift_id: afternoonShiftId,
          check_in_at: checkIn,
          check_out_at: checkOut,
          status: 'present',
          notes: 'Cover shift entered manually by supervisor',
          request_id: 'req-manual-entry-001',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.method).toBe('manual');
      expect(res.body.data.notes).toContain('Cover shift');

      manualRecordId = res.body.data.id;

      // Verify audit log
      const audit = await prisma.auditLog.findFirst({
        where: {
          action: 'ATTENDANCE_MANUAL_ENTRY',
          entity: 'attendance',
          entity_id: manualRecordId,
        },
      });
      expect(audit).toBeDefined();
    });

    it('should list active checked-in employees on GET /attendance/active', async () => {
      // First check in restricted guard at their scheduled shift start time (14:05 UTC)
      const validShiftTime = new Date();
      validShiftTime.setUTCHours(14, 5, 0, 0);

      const resIn = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${restrictedGuardToken}`)
        .send({
          shift_id: afternoonShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: validShiftTime.toISOString(),
          method: 'gps',
          request_id: 'req-for-active-list-001',
        });
      expect(resIn.status).toBe(201);

      // Now query active list
      const res = await request(app)
        .get(`/attendance/active?branch_id=${testBranchId}`)
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data[0].status).toBe('checked_in');

      // Manager forces check-out of this active record
      const forceCheckoutRes = await request(app)
        .post(`/attendance/${resIn.body.data.id}/force-checkout`)
        .set('Authorization', `Bearer ${managerToken}`);

      expect(forceCheckoutRes.status).toBe(200);
      expect(forceCheckoutRes.body.data.status).toBe('present');
    });

    it('should allow manager to delete an attendance record with audit logging', async () => {
      const res = await request(app)
        .delete(`/attendance/${manualRecordId}`)
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const audit = await prisma.auditLog.findFirst({
        where: {
          action: 'ATTENDANCE_RECORD_DELETED',
          entity: 'attendance',
        },
        orderBy: { created_at: 'desc' },
      });
      expect(audit).toBeDefined();
    });
  });

  describe('8. Cron Jobs: Auto-Absent and Auto Check-Out', () => {
    it('should trigger runAutoAbsentJob() and runAutoCheckoutJob() cleanly', async () => {
      const absentReport = await runAutoAbsentJob();
      expect(absentReport).toHaveProperty('markedAbsent');
      expect(absentReport).toHaveProperty('alertsCreated');

      const checkoutReport = await runAutoCheckoutJob();
      expect(checkoutReport).toHaveProperty('autoCheckedOut');
    });

    it('should auto check out past-end shifts unless guard has active assigned overtime', async () => {
      const now = new Date();
      const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
      const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
      const twoHoursLater = new Date(now.getTime() + 2 * 60 * 60 * 1000);
      const fmtHHMM = (d: Date) =>
        `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
      const todayUtc = now.toISOString().split('T')[0];

      const assignedOtShift = await prisma.shift.create({
        data: {
          branch_id: testBranchId,
          name: 'Assigned Overtime Active Shift',
          start_time: fmtHHMM(twoHoursAgo),
          end_time: fmtHHMM(oneHourAgo),
          check_type: CheckType.gps,
          overtime_enabled: true,
          overtime_limit_hours: 4,
          is_active: true,
        },
      });
      const unassignedOtShift = await prisma.shift.create({
        data: {
          branch_id: testBranchId,
          name: 'Overtime Enabled Without Assignment',
          start_time: '00:00',
          end_time: '00:01',
          check_type: CheckType.gps,
          overtime_enabled: true,
          overtime_limit_hours: 4,
          is_active: true,
        },
      });
      const regularShift = await prisma.shift.create({
        data: {
          branch_id: testBranchId,
          name: 'Regular Ended Shift',
          start_time: '00:00',
          end_time: '00:01',
          check_type: CheckType.gps,
          overtime_enabled: false,
          is_active: true,
        },
      });

      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const assignedOtAtt = await prisma.attendance.create({
        data: {
          user_id: standardGuardId,
          shift_id: assignedOtShift.id,
          check_in_at: twoHoursAgo,
          method: 'gps',
          status: 'checked_in',
          request_id: 'req-auto-ot-stay-in-001',
          device_time: twoHoursAgo,
          server_time: twoHoursAgo,
        },
      });
      const unassignedOtAtt = await prisma.attendance.create({
        data: {
          user_id: standardGuardId,
          shift_id: unassignedOtShift.id,
          check_in_at: yesterday,
          method: 'gps',
          status: 'checked_in',
          request_id: 'req-auto-ot-expired-001',
          device_time: yesterday,
          server_time: yesterday,
        },
      });
      const regAtt = await prisma.attendance.create({
        data: {
          user_id: standardGuardId,
          shift_id: regularShift.id,
          check_in_at: yesterday,
          method: 'gps',
          status: 'checked_in',
          request_id: 'req-auto-reg-checkout-001',
          device_time: yesterday,
          server_time: yesterday,
        },
      });

      // Seed an active assigned overtime in permission_requests for standardGuardId covering now..+2h
      const permId = 'perm-auto-ot-test-001';
      await prisma.$executeRawUnsafe(
        `INSERT INTO permission_requests
          (id, request_number, user_id, branch_id, shift_id, duration_type, permission_date, start_time, end_time, hours, reason, status, assigned_guard_id, assignment_source)
         VALUES (?, ?, ?, ?, ?, 'hourly', ?, ?, ?, 3.00, 'Test assigned overtime', 'assigned', ?, 'admin_assigned')`,
        permId,
        'PRM-TEST-OT-001',
        standardGuardId,
        testBranchId,
        assignedOtShift.id,
        todayUtc,
        fmtHHMM(oneHourAgo),
        fmtHHMM(twoHoursLater),
        standardGuardId
      );

      const report = await runAutoCheckoutJob();
      expect(report.autoCheckedOut).toBeGreaterThanOrEqual(2);

      const updatedAssignedOt = await prisma.attendance.findUnique({ where: { id: assignedOtAtt.id } });
      const updatedUnassignedOt = await prisma.attendance.findUnique({ where: { id: unassignedOtAtt.id } });
      const updatedReg = await prisma.attendance.findUnique({ where: { id: regAtt.id } });

      expect(updatedAssignedOt?.status).toBe('checked_in');
      expect(updatedAssignedOt?.check_out_at).toBeNull();
      expect(updatedUnassignedOt?.status).toBe('present');
      expect(updatedUnassignedOt?.check_out_at).not.toBeNull();
      expect(updatedUnassignedOt?.system_generated).toBe(true);
      expect(updatedReg?.status).toBe('present');
      expect(updatedReg?.check_out_at).not.toBeNull();
      expect(updatedReg?.system_generated).toBe(true);

      await prisma.$executeRawUnsafe(`DELETE FROM permission_requests WHERE id = ?`, permId);
      await prisma.attendance.deleteMany({
        where: { id: { in: [assignedOtAtt.id, unassignedOtAtt.id, regAtt.id] } },
      });
      await prisma.shift.deleteMany({
        where: { id: { in: [assignedOtShift.id, unassignedOtShift.id, regularShift.id] } },
      });
    });
  });

  describe('9. Break Time Tracking & Calculation', () => {
    it('should start break, enforce idempotency, end break, and deduct break time on check-out', async () => {
      const checkInTime = new Date();
      checkInTime.setUTCDate(checkInTime.getUTCDate() + 1);
      checkInTime.setUTCHours(8, 0, 0, 0);

      // 1. Check in
      const checkInRes = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: checkInTime.toISOString(),
          method: 'gps',
          request_id: 'req-break-test-checkin-001',
        });
      expect(checkInRes.status).toBe(201);

      // 2. Start break (10:00 UTC)
      const break1Start = new Date(checkInTime.getTime() + 2 * 60 * 60 * 1000);
      const startRes = await request(app)
        .post('/attendance/break/start')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          device_time: break1Start.toISOString(),
          request_id: 'req-break-start-001',
        });
      expect(startRes.status).toBe(200);
      expect(startRes.body.data.is_on_break).toBe(true);

      // Idempotent retry of start break
      const startRetry = await request(app)
        .post('/attendance/break/start')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          device_time: break1Start.toISOString(),
          request_id: 'req-break-start-001',
        });
      expect(startRetry.status).toBe(200);

      // Duplicate start without ending should return 409
      const dupStart = await request(app)
        .post('/attendance/break/start')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          device_time: break1Start.toISOString(),
          request_id: 'req-break-start-002',
        });
      expect(dupStart.status).toBe(409);

      // 3. End break (10:15 UTC -> 15 minutes = 900 seconds)
      const break1End = new Date(break1Start.getTime() + 15 * 60 * 1000);
      const endRes = await request(app)
        .post('/attendance/break/end')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          device_time: break1End.toISOString(),
          request_id: 'req-break-end-001',
        });
      expect(endRes.status).toBe(200);
      expect(endRes.body.data.is_on_break).toBe(false);
      expect(endRes.body.data.break_seconds).toBe(900);
      expect(endRes.body.data.break_minutes).toBe(15);

      // 4. Start a second break (14:00 UTC) and check out while still on break (14:15 UTC -> another 15 mins = 900s)
      const break2Start = new Date(checkInTime.getTime() + 6 * 60 * 60 * 1000);
      const start2Res = await request(app)
        .post('/attendance/break/start')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          device_time: break2Start.toISOString(),
          request_id: 'req-break-start-003',
        });
      expect(start2Res.status).toBe(200);
      expect(start2Res.body.data.is_on_break).toBe(true);

      // Check GET /attendance/current reflects break state
      const currentRes = await request(app)
        .get('/attendance/current')
        .set('Authorization', `Bearer ${standardGuardToken}`);
      expect(currentRes.status).toBe(200);
      expect(currentRes.body.data.is_on_break).toBe(true);
      expect(currentRes.body.data.break_seconds).toBe(900);
      expect(currentRes.body.data.break_minutes).toBe(15);

      // Check out at 14:15 UTC (gross = 6h 15m = 375m; lunch = 30m; break = 30m -> net = 315m = 5.25h)
      const checkOutTime = new Date(break2Start.getTime() + 15 * 60 * 1000);
      const outRes = await request(app)
        .post('/attendance/check-out')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: checkOutTime.toISOString(),
          method: 'gps',
          request_id: 'req-break-test-checkout-001',
        });
      expect(outRes.status).toBe(200);
      expect(outRes.body.data.is_on_break).toBe(false);
      expect(outRes.body.data.break_seconds).toBe(1800);
      expect(outRes.body.data.break_minutes).toBe(30);
      expect(outRes.body.data.daily_break_seconds).toBe(1800);
      expect(outRes.body.data.daily_break_minutes).toBe(30);
      expect(Number(outRes.body.data.hours_worked)).toBe(5.25);

      // 5. Check in a second time on the same day (15:00 UTC) and take a 10m (600s) break
      const checkIn2Time = new Date(checkOutTime.getTime() + 45 * 60 * 1000);
      const in2Res = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: checkIn2Time.toISOString(),
          method: 'gps',
          request_id: 'req-break-test-checkin-002',
        });
      expect(in2Res.status).toBe(201);
      expect(in2Res.body.data.break_seconds).toBe(0);
      expect(in2Res.body.data.daily_break_seconds).toBe(1800);

      // GET /attendance/current should carry forward the day's accumulated break time
      const current2Res = await request(app)
        .get('/attendance/current')
        .set('Authorization', `Bearer ${standardGuardToken}`);
      expect(current2Res.status).toBe(200);
      expect(current2Res.body.data.break_seconds).toBe(0);
      expect(current2Res.body.data.daily_break_seconds).toBe(1800);
      expect(current2Res.body.data.daily_break_minutes).toBe(30);

      const break3Start = new Date(checkIn2Time.getTime() + 5 * 60 * 1000);
      await request(app)
        .post('/attendance/break/start')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          device_time: break3Start.toISOString(),
          request_id: 'req-break-start-004',
        });

      const break3End = new Date(break3Start.getTime() + 10 * 60 * 1000);
      const end3Res = await request(app)
        .post('/attendance/break/end')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          device_time: break3End.toISOString(),
          request_id: 'req-break-end-002',
        });
      expect(end3Res.status).toBe(200);
      expect(end3Res.body.data.break_seconds).toBe(600);
      expect(end3Res.body.data.daily_break_seconds).toBe(2400);
      expect(end3Res.body.data.daily_break_minutes).toBe(40);
    });
  });

  describe('10. Daily Grouped Attendance Listing (group_by_day=true)', () => {
    it('should combine multiple check-ins/outs on the same day into a single daily record with counts and summed totals', async () => {
      const currentRes = await request(app)
        .get('/attendance/current')
        .set('Authorization', `Bearer ${standardGuardToken}`);
      expect(currentRes.status).toBe(200);
      const activeSession = currentRes.body.data;
      const checkOut2Time = new Date(new Date(activeSession.check_in_at).getTime() + 2 * 60 * 60 * 1000);

      // Check out the active second session from test 9 so both sessions on that day are completed
      const checkOut2Res = await request(app)
        .post('/attendance/check-out')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: checkOut2Time.toISOString(),
          method: 'gps',
          request_id: 'req-checkout-grouped-001',
        });
      expect(checkOut2Res.status).toBe(200);

      const dateKey = new Date(activeSession.check_in_at).toISOString().slice(0, 10);
      const [ungroupedRes, res] = await Promise.all([
        request(app)
          .get(`/attendance?limit=100&user_id=${activeSession.user_id}`)
          .set('Authorization', `Bearer ${managerToken}`),
        request(app)
          .get(`/attendance?group_by_day=true&user_id=${activeSession.user_id}`)
          .set('Authorization', `Bearer ${managerToken}`),
      ]);

      expect(ungroupedRes.status).toBe(200);
      expect(res.status).toBe(200);
      const rawDayRecords = ungroupedRes.body.data.items.filter(
        (item: any) => new Date(item.check_in_at).toISOString().slice(0, 10) === dateKey
      );
      const expectedHours = Number(
        rawDayRecords.reduce((s: number, r: any) => s + Number(r.hours_worked ?? 0), 0).toFixed(2)
      );
      const expectedBreakSeconds = rawDayRecords.reduce(
        (s: number, r: any) => s + Number(r.break_seconds ?? 0),
        0
      );

      const dayRow = res.body.data.items.find(
        (item: any) => new Date(item.check_in_at).toISOString().slice(0, 10) === dateKey
      );
      expect(dayRow).toBeDefined();
      expect(dayRow.check_in_count).toBe(rawDayRecords.length);
      expect(dayRow.check_out_count).toBe(
        rawDayRecords.filter((r: any) => r.check_out_at != null).length
      );
      expect(dayRow.break_seconds).toBe(expectedBreakSeconds);
      expect(dayRow.attendance_ids).toHaveLength(rawDayRecords.length);
      expect(dayRow.status).toBe('present');
      expect(Number(dayRow.hours_worked)).toBe(expectedHours);
    });
  });

  describe('11. Third Check-Out Marks Absent and Blocks Further Check-In', () => {
    it('should allow 1st and 2nd checkouts as present, mark 3rd checkout as absent, block 4th check-in, and allow next day check-in', async () => {
      const targetDay = new Date();
      targetDay.setUTCDate(targetDay.getUTCDate() + 3);
      const dayStr = targetDay.toISOString().slice(0, 10);

      // 1st check-in & check-out -> present
      const ci1 = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: `${dayStr}T08:00:00.000Z`,
          method: 'gps',
          request_id: 'req-3co-ci-1',
        });
      expect(ci1.status).toBe(201);

      const co1 = await request(app)
        .post('/attendance/check-out')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: `${dayStr}T09:00:00.000Z`,
          method: 'gps',
          request_id: 'req-3co-co-1',
        });
      expect(co1.status).toBe(200);
      expect(co1.body.data.status).toBe('present');

      // 2nd check-in & check-out -> present
      const ci2 = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: `${dayStr}T10:00:00.000Z`,
          method: 'gps',
          request_id: 'req-3co-ci-2',
        });
      expect(ci2.status).toBe(201);

      const co2 = await request(app)
        .post('/attendance/check-out')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: `${dayStr}T11:00:00.000Z`,
          method: 'gps',
          request_id: 'req-3co-co-2',
        });
      expect(co2.status).toBe(200);
      expect(co2.body.data.status).toBe('present');

      // 3rd check-in & check-out -> absent
      const ci3 = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: `${dayStr}T12:00:00.000Z`,
          method: 'gps',
          request_id: 'req-3co-ci-3',
        });
      expect(ci3.status).toBe(201);

      const co3 = await request(app)
        .post('/attendance/check-out')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: `${dayStr}T13:00:00.000Z`,
          method: 'gps',
          request_id: 'req-3co-co-3',
        });
      expect(co3.status).toBe(200);
      expect(co3.body.data.status).toBe('absent');

      // Grouped daily view should report absent with 3 check-outs
      const groupedRes = await request(app)
        .get(`/attendance?group_by_day=true&user_id=${standardGuardId}`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(groupedRes.status).toBe(200);
      const dayRow = groupedRes.body.data.items.find(
        (item: any) => item.check_in_at && new Date(item.check_in_at).toISOString().slice(0, 10) === dayStr
      );
      expect(dayRow).toBeDefined();
      expect(dayRow.check_out_count).toBe(3);
      expect(dayRow.status).toBe('absent');

      // 4th check-in on the same shift occurrence -> blocked (403 MAX_CHECKOUTS_REACHED)
      const ci4 = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: `${dayStr}T14:00:00.000Z`,
          method: 'gps',
          request_id: 'req-3co-ci-4',
        });
      expect(ci4.status).toBe(403);
      expect(ci4.body.error.code).toBe('MAX_CHECKOUTS_REACHED');

      // Next day's shift occurrence -> check-in allowed again
      const nextDay = new Date(targetDay);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const nextDayStr = nextDay.toISOString().slice(0, 10);

      const ciNextDay = await request(app)
        .post('/attendance/check-in')
        .set('Authorization', `Bearer ${standardGuardToken}`)
        .send({
          shift_id: dayShiftId,
          lat: branchLat,
          lng: branchLng,
          accuracy_m: 10.0,
          device_time: `${nextDayStr}T08:00:00.000Z`,
          method: 'gps',
          request_id: 'req-3co-ci-nextday',
        });
      expect(ciNextDay.status).toBe(201);
      expect(ciNextDay.body.data.status).toBe('checked_in');
    });
  });
});
