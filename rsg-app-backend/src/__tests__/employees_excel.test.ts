import request from 'supertest';
import * as XLSX from 'xlsx';
import bcrypt from 'bcrypt';
import app from '../app';
import { prisma } from '../config/prisma';
import { signAccessToken } from '../utils/jwt';
import { Role, UserStatus } from '@prisma/client';

describe('RSG Employee Excel Export, Template & Bulk Import', () => {
  let managerToken: string;
  let guardToken: string;
  let testClientId: string;
  let testBranchId: string;

  const createdEmails = [
    'excel-mgr-test@region.com',
    'excel-guard-test@region.com',
    'excel-admin-hidden@region.com',
    'excel-existing-emp@region.com',
    'excel-import-one@region.com',
    'excel-import-two@region.com',
    'excel-import-three@region.com',
  ];

  const createdUsernames = ['excelexisting', 'excelimp1', 'excelimp2', 'excelimp3'];

  beforeAll(async () => {
    // Clean up any leftover records from prior runs
    await prisma.user.deleteMany({
      where: {
        OR: [{ email: { in: createdEmails } }, { username: { in: createdUsernames } }],
      },
    });
    await prisma.branch.deleteMany({ where: { id: 'branch-emp-excel-01' } });
    await prisma.client.deleteMany({ where: { code: 'EMP-XLS-01' } });

    const client = await prisma.client.create({
      data: {
        name: 'Excel Test Security Client',
        code: 'EMP-XLS-01',
        industry: 'Commercial Security',
        contact_name: 'Claire Excel',
        contact_email: 'claire@excelclient.com',
        contact_phone: '+447700900888',
        billing_address: '10 Spreadsheet Way',
        billing_city: 'London',
        billing_state: 'Greater London',
        billing_country: 'United Kingdom',
        billing_zip: 'EC1A 2BB',
        billing_phone: '+447700900888',
        billing_email: 'billing@excelclient.com',
      },
    });
    testClientId = client.id;

    const branch = await prisma.branch.create({
      data: {
        id: 'branch-emp-excel-01',
        name: 'Excel Test Site Alpha',
        client_id: testClientId,
        lat: 51.5074,
        lng: -0.1278,
        radius_m: 150,
      },
    });
    testBranchId = branch.id;

    const manager = await prisma.user.create({
      data: {
        name: 'Excel Manager Tester',
        email: 'excel-mgr-test@region.com',
        password_hash: 'hashed_pw',
        role: Role.manager,
        status: UserStatus.active,
        managerial_access: true,
      },
    });

    const guard = await prisma.user.create({
      data: {
        name: 'Excel Guard Tester',
        email: 'excel-guard-test@region.com',
        password_hash: 'hashed_pw',
        role: Role.employee,
        status: UserStatus.active,
      },
    });

    // Admin user to verify admins are NEVER exported
    await prisma.user.create({
      data: {
        name: 'Hidden Admin Account',
        email: 'excel-admin-hidden@region.com',
        password_hash: 'super_secret_hash_should_never_export',
        role: Role.admin,
        status: UserStatus.active,
      },
    });

    // Existing employee to verify export & duplicate detection on import
    await prisma.user.create({
      data: {
        name: 'Existing Excel Guard',
        email: 'excel-existing-emp@region.com',
        username: 'excelexisting',
        phone: '+447700900777',
        position: 'Senior Officer',
        password_hash: 'secret_hash_12345',
        role: Role.employee,
        status: UserStatus.active,
        hourly_rate: 16.25,
        weekly_hours: 40,
        break_minutes: 30,
        client_id: testClientId,
        branch_id: testBranchId,
        licence_number: 'SIA-EXCEL-001',
        licence_expiry_date: '2028-10-01',
      },
    });

    managerToken = signAccessToken({
      sub: manager.id,
      role: Role.manager,
      email: manager.email,
      branch_id: null,
      managerial_access: true,
    });

    guardToken = signAccessToken({
      sub: guard.id,
      role: Role.employee,
      email: guard.email,
      branch_id: null,
      managerial_access: false,
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: {
        OR: [{ email: { in: createdEmails } }, { username: { in: createdUsernames } }],
      },
    });
    await prisma.branch.deleteMany({ where: { id: 'branch-emp-excel-01' } });
    await prisma.client.deleteMany({ where: { code: 'EMP-XLS-01' } });
  });

  describe('1. Role-based access control', () => {
    it('blocks non-manager employees from exporting, downloading template, or importing (403)', async () => {
      const exportRes = await request(app)
        .get('/employees/export')
        .set('Authorization', `Bearer ${guardToken}`);
      expect(exportRes.status).toBe(403);

      const templateRes = await request(app)
        .get('/employees/template')
        .set('Authorization', `Bearer ${guardToken}`);
      expect(templateRes.status).toBe(403);

      const importRes = await request(app)
        .post('/employees/import')
        .set('Authorization', `Bearer ${guardToken}`);
      expect(importRes.status).toBe(403);
    });
  });

  describe('2. Download Employee Excel Template', () => {
    it('downloads a valid .xlsx workbook with Employees_Template and Instructions sheets', async () => {
      const res = await request(app)
        .get('/employees/template')
        .set('Authorization', `Bearer ${managerToken}`)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (chunk) => chunks.push(chunk));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(res.headers['content-disposition']).toContain('employees-import-template.xlsx');

      const wb = XLSX.read(res.body as Buffer, { type: 'buffer' });
      expect(wb.SheetNames).toContain('Employees_Template');
      expect(wb.SheetNames).toContain('Instructions');

      const sampleRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
        wb.Sheets['Employees_Template']
      );
      expect(sampleRows.length).toBeGreaterThanOrEqual(2);
      expect(sampleRows[0]).toHaveProperty('name');
      expect(sampleRows[0]).toHaveProperty('email');
      expect(sampleRows[0]).toHaveProperty('password');
      expect(sampleRows[0]).not.toHaveProperty('pay_rate');
      expect(sampleRows[0]).not.toHaveProperty('weekly_hours');
      expect(sampleRows[0]).not.toHaveProperty('break_minutes');
    });
  });

  describe('3. Export Employees to Excel', () => {
    it('exports filtered employees to .xlsx, excludes admins, and omits password hashes', async () => {
      const res = await request(app)
        .get(`/employees/export?branch_id=${testBranchId}&search=Existing`)
        .set('Authorization', `Bearer ${managerToken}`)
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (chunk) => chunks.push(chunk));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(res.headers['content-disposition']).toMatch(/attachment; filename="employees-\d{4}-\d{2}-\d{2}\.xlsx"/);

      const wb = XLSX.read(res.body as Buffer, { type: 'buffer' });
      expect(wb.SheetNames).toContain('Employees');

      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Employees']);
      expect(rows.length).toBe(1);
      expect(rows[0]['Full Name']).toBe('Existing Excel Guard');
      expect(rows[0]['Email']).toBe('excel-existing-emp@region.com');
      expect(rows[0]).not.toHaveProperty('Pay Rate (£/hr)');
      expect(rows[0]).not.toHaveProperty('Weekly Hours');
      expect(rows[0]).not.toHaveProperty('Break Minutes');
      expect(rows[0]['Branch']).toBe('Excel Test Site Alpha');
      expect(rows[0]['Company / Client']).toBe('Excel Test Security Client');

      // Security checks: no password column & no admin accounts
      expect(Object.keys(rows[0]).join(',').toLowerCase()).not.toContain('password');
      expect(rows.find((r) => r['Email'] === 'excel-admin-hidden@region.com')).toBeUndefined();
    });
  });

  describe('4. Bulk Import Employees from Excel', () => {
    it('imports valid rows, hashes passwords, resolves branch/client, and reports row-level errors', async () => {
      const rows = [
        // Row 2: Valid employee with branch name (inherits client from branch) and DD/MM/YYYY date
        {
          name: 'Import Guard One',
          email: 'excel-import-one@region.com',
          phone: '+447700901001',
          password: 'ValidPassword1!',
          pay_rate: 15.75,
          username: 'excelimp1',
          position: 'Patrol Officer',
          date_of_birth: '15/06/1992',
          weekly_hours: 40,
          break_minutes: 30,
          joining_date: '2026-01-10',
          licence_number: 'SIA-IMP-101',
          licence_expiry_date: '2028-06-30',
          branch: 'Excel Test Site Alpha',
          role: 'employee',
          status: 'active',
          managerial_access: 'false',
        },
        // Row 3: Valid manager with client code & currency symbol in pay_rate
        {
          name: 'Import Manager Two',
          email: 'excel-import-two@region.com',
          phone: '+447700901002',
          password: 'ValidPassword2!',
          pay_rate: '£21.50',
          username: 'excelimp2',
          position: 'Site Supervisor',
          client: 'EMP-XLS-01',
          role: 'manager',
          managerial_access: 'yes',
          restrict_early_start: 'no',
          auto_checkout: 'false',
        },
        // Row 4: Duplicate email already in DB
        {
          name: 'Duplicate DB User',
          email: 'excel-existing-emp@region.com',
          phone: '+447700901003',
          password: 'ValidPassword3!',
          pay_rate: 15,
        },
        // Row 5: Duplicate email within the same uploaded file
        {
          name: 'Duplicate File User',
          email: 'excel-import-one@region.com',
          phone: '+447700901004',
          password: 'ValidPassword4!',
          pay_rate: 15,
        },
        // Row 6: Multiple validation errors (short name, bad email, short password, invalid role, bad branch)
        {
          name: 'Ab',
          email: 'not-an-email',
          phone: '12',
          password: 'short',
          pay_rate: -5,
          branch: 'Non Existent Site',
          role: 'admin',
        },
      ];

      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Employees_Template');
      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

      const res = await request(app)
        .post('/employees/import')
        .set('Authorization', `Bearer ${managerToken}`)
        .field('request_id', 'test-emp-import-req-001')
        .attach('file', buffer, {
          filename: 'employees-bulk.xlsx',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.totalRows).toBe(5);
      expect(res.body.data.importedCount).toBe(2);
      expect(res.body.data.failedCount).toBe(3);
      expect(res.body.data.created).toHaveLength(2);
      expect(res.body.data.errors).toHaveLength(3);

      // Verify Row 2 persisted with hashed password, inherited client_id, and normalized DOB
      const emp1 = await prisma.user.findUnique({
        where: { email: 'excel-import-one@region.com' },
      });
      expect(emp1).not.toBeNull();
      expect(emp1?.branch_id).toBe(testBranchId);
      expect(emp1?.client_id).toBe(testClientId);
      expect(emp1?.date_of_birth).toBe('1992-06-15');
      expect(emp1?.id_number).toBe('SIA-IMP-101');
      expect(await bcrypt.compare('ValidPassword1!', emp1!.password_hash)).toBe(true);

      // Verify Row 3 persisted with boolean flags and ignored legacy pay_rate column
      const emp2 = await prisma.user.findUnique({
        where: { email: 'excel-import-two@region.com' },
      });
      expect(emp2).not.toBeNull();
      expect(emp2?.hourly_rate).toBeNull();
      expect(emp2?.role).toBe(Role.manager);
      expect(emp2?.managerial_access).toBe(true);
      expect(emp2?.restrict_early_start).toBe(false);
      expect(emp2?.auto_checkout).toBe(false);

      // Verify row-level errors are clear and never echo passwords
      const row6Err = res.body.data.errors.find((e: any) => e.row === 6);
      expect(row6Err).toBeDefined();
      expect(row6Err.errors.join(' ')).not.toContain('short');

      // Verify audit log recorded without passwords
      const audit = await prisma.auditLog.findFirst({
        where: { action: 'EMPLOYEES_IMPORTED', entity: 'users' },
        orderBy: { created_at: 'desc' },
      });
      expect(audit).not.toBeNull();
      expect(JSON.stringify(audit?.details)).not.toContain('ValidPassword1!');
    });

    it('rejects non-Excel files with 400 INVALID_FILE_TYPE', async () => {
      const res = await request(app)
        .post('/employees/import')
        .set('Authorization', `Bearer ${managerToken}`)
        .attach('file', Buffer.from('plain text file'), {
          filename: 'employees.txt',
          contentType: 'text/plain',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_FILE_TYPE');
    });

    it('rejects empty worksheet with 400 EMPTY_SHEET', async () => {
      const ws = XLSX.utils.aoa_to_sheet([['name', 'email', 'phone', 'password', 'pay_rate']]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Employees_Template');
      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

      const res = await request(app)
        .post('/employees/import')
        .set('Authorization', `Bearer ${managerToken}`)
        .attach('file', buffer, {
          filename: 'empty.xlsx',
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('EMPTY_SHEET');
    });
  });
});
