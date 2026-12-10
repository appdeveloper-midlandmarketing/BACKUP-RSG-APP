import request from 'supertest';
import bcrypt from 'bcrypt';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { Role, UserStatus } from '@prisma/client';
import { initSosDb } from './sos.db';

describe('RSG SOS Emergency Panic & Escalation System', () => {
  const managerEmail = 'manager-sos-test@region.com';
  const guardEmail = 'guard-sos-test@region.com';
  const guard2Email = 'guard2-sos-test@region.com';
  const suspendedGuardEmail = 'suspended-sos-test@region.com';
  const testPassword = 'Password123!';

  let managerToken: string;
  let guardToken: string;
  let guard2Token: string;
  let suspendedGuardToken: string;

  let testBranchId: string;
  let testGuardId: string;
  let testGuard2Id: string;
  let suspendedGuardId: string;
  let activeSosId: string;

  beforeAll(async () => {
    await initSosDb();
    const passwordHash = await bcrypt.hash(testPassword, 10);

    // 1. Create dedicated branch
    const branch = await prisma.branch.create({
      data: {
        name: 'RSG SOS Testing Base',
        address: '99 Canary Wharf, London',
        lat: 51.5054,
        lng: -0.0235,
        radius_m: 200,
        is_active: true,
      },
    });
    testBranchId = branch.id;

    // 2. Create Operations Manager
    const manager = await prisma.user.create({
      data: {
        name: 'SOS Operations Manager',
        email: managerEmail,
        password_hash: passwordHash,
        role: Role.manager,
        status: UserStatus.active,
        branch_id: branch.id,
        managerial_access: true,
      },
    });

    // 3. Create Standard Guard
    const guard = await prisma.user.create({
      data: {
        name: 'Active Duty Guard',
        email: guardEmail,
        password_hash: passwordHash,
        role: Role.employee,
        status: UserStatus.active,
        branch_id: branch.id,
        phone: '+447000000001',
      },
    });
    testGuardId = guard.id;

    // 4. Create Guard 2 (for permission isolation tests)
    const guard2 = await prisma.user.create({
      data: {
        name: 'Second Duty Guard',
        email: guard2Email,
        password_hash: passwordHash,
        role: Role.employee,
        status: UserStatus.active,
        branch_id: branch.id,
        phone: '+447000000002',
      },
    });
    testGuard2Id = guard2.id;

    // 5. Create Suspended Guard
    const suspendedGuard = await prisma.user.create({
      data: {
        name: 'Suspended Duty Guard',
        email: suspendedGuardEmail,
        password_hash: passwordHash,
        role: Role.employee,
        status: UserStatus.suspended,
        branch_id: branch.id,
        phone: '+447000000003',
      },
    });
    suspendedGuardId = suspendedGuard.id;

    // Obtain JWT tokens
    const loginManager = await request(app).post('/auth/login').send({
      email: managerEmail,
      password: testPassword,
    });
    managerToken = loginManager.body.data.accessToken;

    const loginGuard = await request(app).post('/auth/login').send({
      email: guardEmail,
      password: testPassword,
    });
    guardToken = loginGuard.body.data.accessToken;

    const loginGuard2 = await request(app).post('/auth/login').send({
      email: guard2Email,
      password: testPassword,
    });
    guard2Token = loginGuard2.body.data.accessToken;
  });

  afterAll(async () => {
    // Cleanup created test records
    try {
      await prisma.$executeRawUnsafe(`DELETE FROM sos_history WHERE sos_id IN (SELECT id FROM sos_alerts WHERE branch_id = '${testBranchId}')`);
      await prisma.$executeRawUnsafe(`DELETE FROM sos_alerts WHERE branch_id = '${testBranchId}'`);
      await prisma.alert.deleteMany({ where: { branch_id: testBranchId } });
      await prisma.user.deleteMany({
        where: {
          email: {
            in: [managerEmail, guardEmail, guard2Email, suspendedGuardEmail],
          },
        },
      });
      await prisma.branch.delete({ where: { id: testBranchId } });
    } catch (e) {
      // ignore cleanup errors
    }
  });

  describe('1. Emergency Control Room Config', () => {
    it('should return emergency control numbers and branch info', async () => {
      const res = await request(app)
        .get('/sos/config')
        .set('Authorization', `Bearer ${guardToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('control_room_phone');
      expect(res.body.data).toHaveProperty('emergency_services_number');
      expect(res.body.data.emergency_services_number).toBe('999');
    });
  });

  describe('2. Trigger SOS Panic Alert', () => {
    it('should successfully trigger an SOS alert with GPS and store UTC times', async () => {
      const res = await request(app)
        .post('/sos')
        .set('Authorization', `Bearer ${guardToken}`)
        .send({
          lat: 51.50541,
          lng: -0.02352,
          accuracy_m: 8.5,
          device_time: '2026-11-24T10:00:00.000Z',
          branch_id: testBranchId,
          note: 'Immediate intruder alert at perimeter',
          request_id: 'req-sos-test-001',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const alert = res.body.data.alert;
      expect(alert).toBeDefined();
      activeSosId = alert.id;

      expect(alert.status).toBe('active');
      expect(alert.user_id).toBe(testGuardId);
      expect(alert.branch_id).toBe(testBranchId);
      expect(alert.user_name).toBe('Active Duty Guard');
      expect(alert.device_time).toBeDefined();
      expect(alert.server_time).toBeDefined();

      // Verify Alert item in central Alerts queue was created
      const queueAlert = await prisma.alert.findFirst({
        where: { branch_id: testBranchId, type: 'panic' },
      });
      expect(queueAlert).toBeDefined();
      expect(queueAlert?.severity).toBe('critical');
    });

    it('should return existing alert when duplicate request_id is sent (Idempotency)', async () => {
      const res = await request(app)
        .post('/sos')
        .set('Authorization', `Bearer ${guardToken}`)
        .send({
          lat: 51.50541,
          lng: -0.02352,
          accuracy_m: 8.5,
          device_time: '2026-11-24T10:00:00.000Z',
          branch_id: testBranchId,
          note: 'Duplicate send',
          request_id: 'req-sos-test-001',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.alert.id).toBe(activeSosId);
    });

    it('should reject SOS alert if GPS coordinates are missing (Validation)', async () => {
      const res = await request(app)
        .post('/sos')
        .set('Authorization', `Bearer ${guardToken}`)
        .send({
          note: 'Missing coordinates',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should reject login for suspended users (Rule 4)', async () => {
      const loginRes = await request(app).post('/auth/login').send({
        email: suspendedGuardEmail,
        password: testPassword,
      });

      expect(loginRes.status).toBe(403);
      expect(loginRes.body.error.code).toBe('ACCOUNT_SUSPENDED');
    });
  });

  describe('3. Active Alerts Summary & Listing', () => {
    it('should return active SOS summary with count > 0', async () => {
      const res = await request(app)
        .get('/sos/active')
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.activeCount).toBeGreaterThanOrEqual(1);
      expect(res.body.data.activeAlerts.some((a: any) => a.id === activeSosId)).toBe(true);
    });

    it('should get full SOS alert details by ID', async () => {
      const res = await request(app)
        .get(`/sos/${activeSosId}`)
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.alert.id).toBe(activeSosId);
      expect(res.body.data.alert.history).toBeDefined();
      expect(res.body.data.alert.history.length).toBeGreaterThanOrEqual(1);
    });

    it('should block another guard from accessing other guard SOS details (Scope isolation)', async () => {
      const res = await request(app)
        .get(`/sos/${activeSosId}`)
        .set('Authorization', `Bearer ${guard2Token}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('4. Guard Update & Operational Notes', () => {
    it('should allow guard to report safety status update ("safe")', async () => {
      const res = await request(app)
        .post(`/sos/${activeSosId}/guard-update`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({
          status_type: 'safe',
          note: 'Perimeter checked, false trigger by wildlife.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      // Notice: alert remains open until manager closes it
      expect(res.body.data.alert.status).toBe('active');
    });

    it('should reject guard trying to add manager operational notes', async () => {
      const res = await request(app)
        .post(`/sos/${activeSosId}/notes`)
        .set('Authorization', `Bearer ${guardToken}`)
        .send({
          note: 'Guard attempting to add manager dispatch note',
        });

      expect(res.status).toBe(403);
    });

    it('should allow manager to add operational dispatch note', async () => {
      const res = await request(app)
        .post(`/sos/${activeSosId}/notes`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          note: 'Control room contacted site supervisor. Mobile unit en route.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const alertDetails = await request(app)
        .get(`/sos/${activeSosId}`)
        .set('Authorization', `Bearer ${managerToken}`);

      const notesHistory = alertDetails.body.data.alert.history.find(
        (h: any) => h.action === 'NOTE_ADDED'
      );
      expect(notesHistory).toBeDefined();
      expect(notesHistory.note).toContain('Mobile unit en route');
    });
  });

  describe('5. Manager Acknowledge and Resolution Workflow', () => {
    it('should allow manager to acknowledge SOS alert', async () => {
      const res = await request(app)
        .patch(`/sos/${activeSosId}/acknowledge`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          note: 'Operations manager acknowledged, monitoring ongoing.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.alert.status).toBe('acknowledged');
    });

    it('should reject resolving SOS alert without mandatory action note', async () => {
      const res = await request(app)
        .patch(`/sos/${activeSosId}/resolve`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should successfully resolve SOS alert with action note and update alerts queue', async () => {
      const res = await request(app)
        .patch(`/sos/${activeSosId}/resolve`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          note: 'Supervisor verified site perimeter. All clear and secure.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.alert.status).toBe('resolved');

      // Check that active summary no longer includes this resolved alert
      const activeRes = await request(app)
        .get('/sos/active')
        .set('Authorization', `Bearer ${managerToken}`);

      const stillActive = activeRes.body.data.activeAlerts.some((a: any) => a.id === activeSosId);
      expect(stillActive).toBe(false);
    });

    it('should reject further resolve calls on already resolved alert', async () => {
      const res = await request(app)
        .patch(`/sos/${activeSosId}/resolve`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          note: 'Attempting to resolve twice',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('SOS_ALREADY_RESOLVED');
    });
  });

  describe('6. Auto-Resolve Assigned Shift & Branch When Not Checked In', () => {
    const rosteredEmail = 'rostered-sos-test@region.com';
    let rosteredToken: string;
    let rosteredUserId: string;
    let assignedBranchId: string;
    let assignedShiftId: string;
    let voidedShiftId: string;

    beforeAll(async () => {
      const passwordHash = await bcrypt.hash(testPassword, 10);

      const assignedBranch = await prisma.branch.create({
        data: {
          name: 'North Face SOS Test Apartments',
          address: '10 North Face Way, London',
          lat: 51.52,
          lng: -0.1,
          radius_m: 150,
          timezone: 'Europe/London',
          is_active: true,
        },
      });
      assignedBranchId = assignedBranch.id;

      // Voided shift on testBranchId (simulating removed AMM Bank assignment)
      const voidedShift = await prisma.shift.create({
        data: {
          branch_id: testBranchId,
          name: 'Voided Day Shift',
          start_time: '08:00',
          end_time: '16:00',
          is_active: true,
        },
      });
      voidedShiftId = voidedShift.id;

      // Active shift on assignedBranchId (simulating Night Gate at North Face Apartments)
      const assignedShift = await prisma.shift.create({
        data: {
          branch_id: assignedBranchId,
          name: 'Night Gate SOS Test',
          start_time: '16:00',
          end_time: '08:00',
          is_active: true,
        },
      });
      assignedShiftId = assignedShift.id;

      // Guard with branch_id = null (like Parker)
      const rosteredGuard = await prisma.user.create({
        data: {
          name: 'Rostered Guard SOS Test',
          email: rosteredEmail,
          password_hash: passwordHash,
          role: Role.employee,
          status: UserStatus.active,
          branch_id: null,
          phone: '+447000000099',
        },
      });
      rosteredUserId = rosteredGuard.id;

      const todayUtc = new Date();
      const todayMidnight = new Date(
        Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate(), 0, 0, 0, 0)
      );
      const yesterdayEnd = new Date(todayMidnight.getTime() - 1);
      const nextMonth = new Date(todayMidnight.getTime() + 30 * 24 * 60 * 60 * 1000);

      // Voided assignment (end_date < start_date) on testBranchId
      await prisma.shiftAssignment.create({
        data: {
          shift_id: voidedShiftId,
          user_id: rosteredUserId,
          start_date: todayMidnight,
          end_date: yesterdayEnd,
        },
      });

      // Active assignment on assignedBranchId
      await prisma.shiftAssignment.create({
        data: {
          shift_id: assignedShiftId,
          user_id: rosteredUserId,
          start_date: todayMidnight,
          end_date: nextMonth,
        },
      });

      const loginRes = await request(app).post('/auth/login').send({
        email: rosteredEmail,
        password: testPassword,
      });
      rosteredToken = loginRes.body.data.accessToken;
    });

    afterAll(async () => {
      try {
        await prisma.$executeRawUnsafe(
          `DELETE FROM sos_history WHERE sos_id IN (SELECT id FROM sos_alerts WHERE user_id = '${rosteredUserId}')`
        );
        await prisma.$executeRawUnsafe(
          `DELETE FROM sos_alerts WHERE user_id = '${rosteredUserId}'`
        );
        await prisma.alert.deleteMany({ where: { owner_id: rosteredUserId } });
        await prisma.shiftAssignment.deleteMany({ where: { user_id: rosteredUserId } });
        await prisma.shift.deleteMany({ where: { id: { in: [assignedShiftId, voidedShiftId] } } });
        await prisma.user.deleteMany({ where: { id: rosteredUserId } });
        await prisma.branch.deleteMany({ where: { id: assignedBranchId } });
      } catch {
        // ignore cleanup errors
      }
    });

    it('should resolve today assigned shift and branch when guard triggers SOS without branch_id/shift_id and is not checked in', async () => {
      const res = await request(app)
        .post('/sos')
        .set('Authorization', `Bearer ${rosteredToken}`)
        .send({
          lat: 51.5201,
          lng: -0.1002,
          accuracy_m: 10,
          device_time: new Date().toISOString(),
          note: 'Emergency SOS triggered before check-in',
          request_id: `req-sos-rostered-${Date.now()}`,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.alert.branch_id).toBe(assignedBranchId);
      expect(res.body.data.alert.branch_name).toBe('North Face SOS Test Apartments');
      expect(res.body.data.alert.shift_id).toBe(assignedShiftId);
      expect(res.body.data.alert.shift_name).toBe('Night Gate SOS Test');
    });

    it('should resolve assigned shift branch in GET /sos/config when user.branch_id is null', async () => {
      const res = await request(app)
        .get('/sos/config')
        .set('Authorization', `Bearer ${rosteredToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.branch_name).toBe('North Face SOS Test Apartments');
    });
  });
});
