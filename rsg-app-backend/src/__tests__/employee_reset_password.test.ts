import request from 'supertest';
import bcrypt from 'bcrypt';
import app from '../app';
import { prisma } from '../config/prisma';
import { Role, UserStatus } from '@prisma/client';

describe('Employee Password Reset & Mobile Login Verification', () => {
  const managerEmail = 'test-mgr-reset@region.com';
  const managerPassword = 'ManagerPassword123!';
  const employeeEmail = 'test-emp-reset@region.com';
  const employeeOldPassword = 'OldPassword123!';
  const employeeNewPassword = 'NewSecretPassword123!';

  let managerToken: string;
  let employeeId: string;

  beforeAll(async () => {
    // 1. Create a test manager
    const managerHash = await bcrypt.hash(managerPassword, 10);
    const mgr = await prisma.user.upsert({
      where: { email: managerEmail },
      update: { password_hash: managerHash, role: Role.manager, status: UserStatus.active },
      create: {
        name: 'Test Reset Manager',
        email: managerEmail,
        password_hash: managerHash,
        role: Role.manager,
        status: UserStatus.active,
      },
    });

    // 2. Create a test employee
    const employeeHash = await bcrypt.hash(employeeOldPassword, 10);
    const emp = await prisma.user.upsert({
      where: { email: employeeEmail },
      update: { password_hash: employeeHash, role: Role.employee, status: UserStatus.active },
      create: {
        name: 'Test Reset Employee',
        email: employeeEmail,
        password_hash: employeeHash,
        role: Role.employee,
        status: UserStatus.active,
      },
    });
    employeeId = emp.id;

    // 3. Log in as manager to get token
    const res = await request(app)
      .post('/auth/login')
      .send({ email: managerEmail, password: managerPassword, client_type: 'web' });

    expect(res.status).toBe(200);
    managerToken = res.body.data.accessToken;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [managerEmail, employeeEmail] } },
    });
    await prisma.$disconnect();
  });

  it('Step 1: Employee can initially log in to mobile app with old password', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: employeeEmail, password: employeeOldPassword, client_type: 'mobile' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(employeeEmail);
  });

  it('Step 2: Manager rejects resetting password with less than 8 characters', async () => {
    const res = await request(app)
      .post(`/employees/${employeeId}/reset-password`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ password: 'short' });

    expect(res.status).toBe(422);
    expect(res.body.error).toBeDefined();
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('Step 3: Manager successfully resets employee password', async () => {
    const res = await request(app)
      .post(`/employees/${employeeId}/reset-password`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ password: employeeNewPassword });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.employee.id).toBe(employeeId);

    // Verify hash in database is valid bcrypt hash (starts with $2b$10$, length 60)
    const updatedUser = await prisma.user.findUnique({ where: { id: employeeId } });
    expect(updatedUser?.password_hash).toMatch(/^\$2[aby]\$\d+\$/);
    expect(updatedUser?.password_hash.length).toBe(60);

    // Verify matches new password
    const matchesNew = await bcrypt.compare(employeeNewPassword, updatedUser!.password_hash);
    expect(matchesNew).toBe(true);

    // Verify does NOT match old password
    const matchesOld = await bcrypt.compare(employeeOldPassword, updatedUser!.password_hash);
    expect(matchesOld).toBe(false);
  });

  it('Step 4: Old password now fails on mobile app login', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: employeeEmail, password: employeeOldPassword, client_type: 'mobile' });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('Step 5: New password successfully logs in on mobile app', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: employeeEmail, password: employeeNewPassword, client_type: 'mobile' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.accessToken).toBeDefined();
  });

  it('Step 6: Login ignores spaces and capital letters in email', async () => {
    // Mixed case and spaces around/inside
    const messyEmail = `  TEST-emp-reset@region.com  `;
    const res = await request(app)
      .post('/auth/login')
      .send({ email: messyEmail, password: employeeNewPassword, client_type: 'mobile' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(employeeEmail);
  });
});
