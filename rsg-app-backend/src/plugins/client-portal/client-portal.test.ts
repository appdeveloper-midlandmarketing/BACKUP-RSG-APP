// Mock pdfkit to avoid ESM fontkit loader issues in jest CommonJS environment
jest.mock('pdfkit', () => {
  return jest.fn().mockImplementation(() => {
    const handlers: Record<string, Function[]> = {};
    const instance: any = {
      on: jest.fn((event: string, handler: Function) => {
        if (!handlers[event]) handlers[event] = [];
        handlers[event].push(handler);
        return instance;
      }),
      fontSize: jest.fn().mockReturnThis(),
      font: jest.fn().mockReturnThis(),
      fillColor: jest.fn().mockReturnThis(),
      strokeColor: jest.fn().mockReturnThis(),
      lineWidth: jest.fn().mockReturnThis(),
      text: jest.fn().mockReturnThis(),
      moveDown: jest.fn().mockReturnThis(),
      rect: jest.fn().mockReturnThis(),
      fill: jest.fn().mockReturnThis(),
      fillAndStroke: jest.fn().mockReturnThis(),
      stroke: jest.fn().mockReturnThis(),
      moveTo: jest.fn().mockReturnThis(),
      lineTo: jest.fn().mockReturnThis(),
      image: jest.fn().mockReturnThis(),
      addPage: jest.fn().mockReturnThis(),
      y: 100,
      end: jest.fn(() => {
        if (handlers['data']) {
          handlers['data'].forEach((cb) => cb(Buffer.from('%PDF-1.4 Mock PDF Content')));
        }
        if (handlers['end']) {
          handlers['end'].forEach((cb) => cb());
        }
      }),
    };
    return instance;
  });
});

import request from 'supertest';
import bcrypt from 'bcrypt';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { initClientPortalDb } from './client-portal.db';
import { Role, UserStatus } from '@prisma/client';

describe('Client Portal Plugin Tests', () => {
  const managerEmail = 'manager-cp-test@region.com';
  const employeeEmail = 'employee-cp-test@region.com';
  const client1Email = 'contact1@testclientcorp.com';
  const client2Email = 'contact2@rivalcompany.com';
  const clientInactiveEmail = 'contact-inactive@suspendedclient.com';
  const testPassword = 'ClientPassword123!';

  let managerToken: string;
  let client1Token: string;
  let client1RefreshToken: string;
  let client2Token: string;
  let client1Id: string;
  let client2Id: string;
  let client1BranchId: string;
  let client2BranchId: string;

  beforeAll(async () => {
    // 1. Run plugin database migrations
    await initClientPortalDb();

    const passwordHash = await bcrypt.hash(testPassword, 10);

    // 2. Seed manager
    await prisma.user.upsert({
      where: { email: managerEmail },
      update: { password_hash: passwordHash, status: UserStatus.active },
      create: {
        id: 'mgr-cp-test-01',
        name: 'Portal Test Manager',
        email: managerEmail,
        password_hash: passwordHash,
        role: Role.manager,
        status: UserStatus.active,
        managerial_access: true,
      },
    });

    // 3. Seed regular employee
    await prisma.user.upsert({
      where: { email: employeeEmail },
      update: { password_hash: passwordHash, status: UserStatus.active },
      create: {
        id: 'emp-cp-test-01',
        name: 'Portal Test Guard',
        email: employeeEmail,
        password_hash: passwordHash,
        role: Role.employee,
        status: UserStatus.active,
        managerial_access: false,
      },
    });

    // Manager login
    const mgrRes = await request(app)
      .post('/auth/login')
      .send({ email: managerEmail, password: testPassword });
    managerToken = mgrRes.body.data.accessToken;

    // 4. Seed Client 1
    const c1 = await prisma.client.upsert({
      where: { code: 'CP-TEST-01' },
      update: {
        password_hash: passwordHash,
        contact_email: client1Email,
        status: 'active',
      },
      create: {
        id: 'client-cp-01',
        name: 'Alpha Prime Security Client',
        code: 'CP-TEST-01',
        industry: 'Logistics',
        contact_name: 'Arthur Pendelton',
        contact_email: client1Email,
        contact_phone: '+44 7700 900111',
        status: 'active',
        password_hash: passwordHash,
        billing_address: '10 Downing Gate',
        billing_city: 'London',
        billing_state: 'Greater London',
        billing_country: 'United Kingdom',
        billing_zip: 'SW1A 2AA',
        billing_phone: '+44 7700 900111',
        billing_email: 'billing@testclientcorp.com',
      },
    });
    client1Id = c1.id;
    await prisma.$executeRawUnsafe(`UPDATE clients SET portal_access = TRUE WHERE id = ?`, client1Id);

    // 5. Seed Client 2 (Competitor/Rival Client for Scope Isolation)
    const c2 = await prisma.client.upsert({
      where: { code: 'CP-TEST-02' },
      update: {
        password_hash: passwordHash,
        contact_email: client2Email,
        status: 'active',
      },
      create: {
        id: 'client-cp-02',
        name: 'Beta Global Industries',
        code: 'CP-TEST-02',
        industry: 'Retail',
        contact_name: 'Beatrice Vance',
        contact_email: client2Email,
        contact_phone: '+44 7700 900222',
        status: 'active',
        password_hash: passwordHash,
        billing_address: '22 Baker St',
        billing_city: 'London',
        billing_state: 'Greater London',
        billing_country: 'United Kingdom',
        billing_zip: 'NW1 6XE',
        billing_phone: '+44 7700 900222',
        billing_email: 'billing@rivalcompany.com',
      },
    });
    client2Id = c2.id;
    await prisma.$executeRawUnsafe(`UPDATE clients SET portal_access = TRUE WHERE id = ?`, client2Id);

    // 6. Seed Inactive Client
    await prisma.client.upsert({
      where: { code: 'CP-TEST-INACT' },
      update: {
        password_hash: passwordHash,
        contact_email: clientInactiveEmail,
        status: 'inactive',
      },
      create: {
        id: 'client-cp-inactive',
        name: 'Inactive Client Co',
        code: 'CP-TEST-INACT',
        industry: 'Construction',
        contact_name: 'Ian Inactive',
        contact_email: clientInactiveEmail,
        contact_phone: '+44 7700 900333',
        status: 'inactive',
        password_hash: passwordHash,
        billing_address: '99 Dormant Way',
        billing_city: 'London',
        billing_state: 'Greater London',
        billing_country: 'United Kingdom',
        billing_zip: 'E1 6AN',
        billing_phone: '+44 7700 900333',
        billing_email: 'inactive@suspendedclient.com',
      },
    });

    // 7. Seed Branch for Client 1
    const b1 = await prisma.branch.upsert({
      where: { id: 'branch-cp-01' },
      update: { client_id: client1Id, is_active: true, deleted_at: null },
      create: {
        id: 'branch-cp-01',
        client_id: client1Id,
        name: 'Alpha Warehouse London',
        address: '10 Downing Gate, London',
        lat: 51.5033,
        lng: -0.1276,
        radius_m: 150,
      },
    });
    client1BranchId = b1.id;

    // 8. Seed Branch for Client 2
    const b2 = await prisma.branch.upsert({
      where: { id: 'branch-cp-02' },
      update: { client_id: client2Id, is_active: true, deleted_at: null },
      create: {
        id: 'branch-cp-02',
        client_id: client2Id,
        name: 'Beta Distribution Hub',
        address: '22 Baker St, London',
        lat: 51.5237,
        lng: -0.1585,
        radius_m: 200,
      },
    });
    client2BranchId = b2.id;

    // 9. Client 1 Login
    const c1LoginRes = await request(app)
      .post('/client/auth/login')
      .send({ email: client1Email, password: testPassword });
    client1Token = c1LoginRes.body.data.accessToken;
    client1RefreshToken = c1LoginRes.body.data.refreshToken;

    // 10. Client 2 Login
    const c2LoginRes = await request(app)
      .post('/client/auth/login')
      .send({ email: client2Email, password: testPassword });
    client2Token = c2LoginRes.body.data.accessToken;
  });

  // ==========================================================================
  // REQUIREMENT 1: CLIENT AUTHENTICATION
  // ==========================================================================
  describe('Requirement 1: Client Authentication & Separation', () => {
    it('rejects employee or manager logging in at /client/auth/login with 401', async () => {
      const res = await request(app)
        .post('/client/auth/login')
        .send({ email: employeeEmail, password: testPassword });

      expect(res.status).toBe(401);
      expect(res.body.error.message).toContain('Admins, managers, and employees cannot use the client portal login');
    });

    it('rejects client login with wrong password with 401', async () => {
      const res = await request(app)
        .post('/client/auth/login')
        .send({ email: client1Email, password: 'WrongPassword999!' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('rejects inactive client with 403 and clear message', async () => {
      const res = await request(app)
        .post('/client/auth/login')
        .send({ email: clientInactiveEmail, password: testPassword });

      expect(res.status).toBe(403);
      expect(res.body.error.message).toContain('Client account is inactive');
    });

    it('successfully logs in active client with portal access enabled', async () => {
      const res = await request(app)
        .post('/client/auth/login')
        .send({ email: client1Email, password: testPassword });

      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toBeDefined();
      expect(res.body.data.refreshToken).toBeDefined();
      expect(res.body.data.client.email || res.body.data.client.contact_email).toBe(client1Email);
      expect(res.body.data.client.portal_access).toBe(true);
    });

    it('refreshes token successfully via /client/auth/refresh', async () => {
      const res = await request(app)
        .post('/client/auth/refresh')
        .send({ refreshToken: client1RefreshToken });

      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toBeDefined();
      expect(res.body.data.refreshToken).toBeDefined();
      // Update client1Token
      client1Token = res.body.data.accessToken;
    });

    it('returns client profile via /client/auth/me', async () => {
      const res = await request(app)
        .get('/client/auth/me')
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.id).toBe(client1Id);
      expect(res.body.data.code).toBe('CP-TEST-01');
    });

    it('prevents regular employee token from accessing /client APIs', async () => {
      // Login as employee to get regular token
      const empRes = await request(app)
        .post('/auth/login')
        .send({ email: employeeEmail, password: testPassword });
      const empToken = empRes.body.data.accessToken;

      const res = await request(app)
        .get('/client/dashboard')
        .set('Authorization', `Bearer ${empToken}`);

      expect(res.status).toBe(401);
      expect(res.body.error.message).toContain('Employee and manager tokens cannot access client portal APIs');
    });
  });

  // ==========================================================================
  // REQUIREMENT 2: STRICT SCOPE ISOLATION
  // ==========================================================================
  describe('Requirement 2: Strict Scope Isolation', () => {
    it('returns 403 when Client 1 tries to query attendance with Client 2 branch ID', async () => {
      const res = await request(app)
        .get(`/client/attendance?branch_id=${client2BranchId}`)
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 403 when Client 1 tries to query patrol logs with Client 2 branch ID', async () => {
      const res = await request(app)
        .get(`/client/patrol?branch_id=${client2BranchId}`)
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 403 when Client 1 tries to submit request for Client 2 branch', async () => {
      const res = await request(app)
        .post('/client/requests')
        .set('Authorization', `Bearer ${client1Token}`)
        .send({
          branch_id: client2BranchId,
          type: 'action_request',
          title: 'Intrusion Test',
          message: 'Trying to request an action on competitor branch',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });
  });

  // ==========================================================================
  // REQUIREMENT 3: READ-ONLY APIS & MASKING SENSITIVE DATA
  // ==========================================================================
  describe('Requirement 3: Read-Only APIs & Masking Sensitive Data', () => {
    it('GET /client/dashboard returns aggregated metrics scoped to client', async () => {
      const res = await request(app)
        .get('/client/dashboard')
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveProperty('guards_on_duty_count');
      expect(res.body.data).toHaveProperty('hours_delivered_today');
      expect(res.body.data).toHaveProperty('hours_delivered_this_month');
      expect(res.body.data).toHaveProperty('patrol_completion_pct');
      expect(res.body.data).toHaveProperty('open_exceptions_count');
      expect(res.body.data.client_code).toBe('CP-TEST-01');
    });

    it('GET /client/branches returns branches and strictly masks guard phone/pay rates/ID', async () => {
      const res = await request(app)
        .get('/client/branches')
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThan(0);

      // Verify each branch and ensure no guard sensitive details exist
      res.body.data.forEach((branch: any) => {
        expect(branch.client_id).toBeUndefined(); // scoped
        branch.on_duty_guards.forEach((guard: any) => {
          expect(guard).toHaveProperty('name');
          expect(guard).toHaveProperty('shift');
          expect(guard).toHaveProperty('clock_in_time');
          // Strict security assertions:
          expect(guard.hourly_rate).toBeUndefined();
          expect(guard.phone).toBeUndefined();
          expect(guard.id_number).toBeUndefined();
          expect(guard.licence_number).toBeUndefined();
          expect(guard.brp_expiry_date).toBeUndefined();
        });
      });
    });

    it('GET /client/patrol includes mandatory disclaimer note that QR confirms scan, not all conditions', async () => {
      const res = await request(app)
        .get('/client/patrol')
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.disclaimer).toContain(
        'A QR scan confirms the physical scan event at the checkpoint, not all site conditions'
      );
    });

    it('GET /client/reports/monthly generates Excel report and logs download', async () => {
      const res = await request(app)
        .get('/client/reports/monthly?format=excel')
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(200);
      expect(res.header['content-type']).toContain('spreadsheetml');
      expect(res.header['content-disposition']).toContain('.xlsx');
    });

    it('GET /client/reports/monthly generates PDF report and logs download', async () => {
      const res = await request(app)
        .get('/client/reports/monthly?format=pdf')
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(200);
      expect(res.header['content-type']).toBe('application/pdf');
      expect(res.header['content-disposition']).toContain('.pdf');
    });
  });

  // ==========================================================================
  // REQUIREMENT 4: CLIENT REQUESTS & MANAGEMENT WORKFLOW
  // ==========================================================================
  describe('Requirement 4: Client Requests & Management Workflow', () => {
    let createdRequestId: string;

    it('client submits a comment or action request for their branch', async () => {
      const res = await request(app)
        .post('/client/requests')
        .set('Authorization', `Bearer ${client1Token}`)
        .send({
          branch_id: client1BranchId,
          type: 'action_request',
          title: 'Extra patrol required at Gate B',
          message: 'Please ensure guards inspect the perimeter fence behind Gate B due to broken floodlight.',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.id).toBeDefined();
      expect(res.body.data.status).toBe('open');
      expect(res.body.data.title).toBe('Extra patrol required at Gate B');
      createdRequestId = res.body.data.id;
    });

    it('client views their submitted requests', async () => {
      const res = await request(app)
        .get('/client/requests')
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      const reqItem = res.body.data.find((r: any) => r.id === createdRequestId);
      expect(reqItem).toBeDefined();
      expect(reqItem.status).toBe('open');
    });

    it('manager views client requests from management API', async () => {
      const res = await request(app)
        .get(`/client/management/${client1Id}/requests`)
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      const reqItem = res.body.data.find((r: any) => r.id === createdRequestId);
      expect(reqItem).toBeDefined();
    });

    it('manager replies to client request and marks it Done', async () => {
      const res = await request(app)
        .post(`/client/management/requests/${createdRequestId}/reply`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          reply: 'Inspected Gate B and temporary floodlight has been deployed.',
          mark_done: true,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('done');
      expect(res.body.data.reply).toContain('temporary floodlight has been deployed');
    });
  });

  // ==========================================================================
  // REQUIREMENT 5: ACCESS LOGGING
  // ==========================================================================
  describe('Requirement 5: Client Access Logging', () => {
    it('records logins and report downloads in client access logs', async () => {
      const res = await request(app)
        .get('/client/access-logs')
        .set('Authorization', `Bearer ${client1Token}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);

      const actions = res.body.data.map((l: any) => l.action);
      expect(actions).toContain('LOGIN');
      expect(actions).toContain('REPORT_DOWNLOAD_EXCEL');
      expect(actions).toContain('REPORT_DOWNLOAD_PDF');
    });
  });

  // ==========================================================================
  // REQUIREMENT 6: WEB PORTAL CLIENT DETAIL PAGE MANAGEMENT CONTROLS
  // ==========================================================================
  describe('Requirement 6: Portal Access Toggle & Password Reset by Manager', () => {
    it('manager checks client portal status', async () => {
      const res = await request(app)
        .get(`/client/management/${client1Id}/access`)
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.portal_access).toBe(true);
      expect(res.body.data.total_requests).toBeGreaterThan(0);
      expect(res.body.data.total_access_logs).toBeGreaterThan(0);
    });

    it('manager disables client portal access on/off', async () => {
      // Toggle OFF
      const toggleOffRes = await request(app)
        .patch(`/client/management/${client1Id}/access`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ portal_access: false });

      expect(toggleOffRes.status).toBe(200);
      expect(toggleOffRes.body.data.portal_access).toBe(false);

      // Verify client cannot log in when portal_access is false
      const loginAttempt = await request(app)
        .post('/client/auth/login')
        .send({ email: client1Email, password: testPassword });

      expect(loginAttempt.status).toBe(403);
      expect(loginAttempt.body.error.code).toBe('PORTAL_ACCESS_DISABLED');

      // Toggle back ON
      const toggleOnRes = await request(app)
        .patch(`/client/management/${client1Id}/access`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ portal_access: true });

      expect(toggleOnRes.status).toBe(200);
      expect(toggleOnRes.body.data.portal_access).toBe(true);
    });

    it('manager resets client password', async () => {
      const newPassword = 'BrandNewPassword456!';
      const res = await request(app)
        .post(`/client/management/${client1Id}/reset-password`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ new_password: newPassword });

      expect(res.status).toBe(200);
      expect(res.body.data.message).toContain('has been updated successfully');

      // Verify client can log in with new password
      const loginRes = await request(app)
        .post('/client/auth/login')
        .send({ email: client1Email, password: newPassword });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data.accessToken).toBeDefined();
    });
  });
});
