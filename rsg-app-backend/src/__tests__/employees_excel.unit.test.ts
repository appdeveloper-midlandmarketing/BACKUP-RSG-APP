import * as XLSX from 'xlsx';
import bcrypt from 'bcrypt';
import { Role, UserStatus } from '@prisma/client';

const mockUserFindMany = jest.fn();
const mockUserCreate = jest.fn();
const mockClientFindMany = jest.fn();
const mockBranchFindMany = jest.fn();
const mockRecordAuditLog = jest.fn();

jest.mock('../config/prisma', () => ({
  prisma: {
    user: {
      findMany: (...args: any[]) => mockUserFindMany(...args),
      create: (...args: any[]) => mockUserCreate(...args),
    },
    client: {
      findMany: (...args: any[]) => mockClientFindMany(...args),
    },
    branch: {
      findMany: (...args: any[]) => mockBranchFindMany(...args),
    },
  },
}));

jest.mock('../utils/audit', () => ({
  recordAuditLog: (...args: any[]) => mockRecordAuditLog(...args),
}));

import {
  exportEmployeesExcel,
  generateEmployeeTemplate,
  importEmployeesFromExcel,
} from '../modules/employees/employee.excel';

describe('Employee Excel Service (Unit Tests)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRecordAuditLog.mockResolvedValue(undefined);
  });

  it('exports filtered employees to a valid .xlsx workbook without passwords and logs audit', async () => {
    mockUserFindMany.mockResolvedValue([
      {
        id: 'emp-1',
        name: 'Alice Security',
        email: 'alice@region.com',
        phone: '+447700900111',
        username: 'alicesec',
        position: 'Security Officer',
        role: Role.employee,
        status: UserStatus.active,
        hourly_rate: '15.50',
        weekly_hours: 40,
        monthly_hours: 160,
        break_minutes: 30,
        client: { id: 'cli-1', name: 'Apex Client', code: 'APEX-01' },
        branch: { id: 'br-1', name: 'Birmingham HQ', client_id: 'cli-1' },
        date_of_birth: '1992-06-15',
        address: '12 High St',
        joining_date: '2026-01-10',
        licence_number: 'SIA-111',
        id_number: 'SIA-111',
        licence_expiry_date: '2028-06-30',
        brp_expiry_date: null,
        managerial_access: false,
        restrict_early_start: true,
        auto_checkout: true,
        created_at: new Date('2026-01-10T09:00:00.000Z'),
      },
    ]);

    const { buffer, filename, count } = await exportEmployeesExcel(
      { status: UserStatus.active, search: 'Alice' },
      'mgr-1'
    );

    expect(count).toBe(1);
    expect(filename).toMatch(/^employees-\d{4}-\d{2}-\d{2}\.xlsx$/);

    // Verify Prisma excludes admin users
    const whereArg = mockUserFindMany.mock.calls[0][0].where;
    expect(whereArg.role).toEqual({ not: Role.admin });

    const wb = XLSX.read(buffer, { type: 'buffer' });
    expect(wb.SheetNames).toContain('Employees');
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Employees']);
    expect(rows).toHaveLength(1);
    expect(rows[0]['Full Name']).toBe('Alice Security');
    expect(rows[0]).not.toHaveProperty('Pay Rate (£/hr)');
    expect(rows[0]).not.toHaveProperty('Weekly Hours');
    expect(rows[0]).not.toHaveProperty('Break Minutes');
    expect(rows[0]['Branch']).toBe('Birmingham HQ');
    expect(rows[0]['Company / Client']).toBe('Apex Client');
    expect(Object.keys(rows[0]).join(',').toLowerCase()).not.toContain('password');

    expect(mockRecordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'mgr-1',
        action: 'EMPLOYEES_EXPORTED',
        entity: 'users',
      })
    );
  });

  it('generates a template workbook with sample rows and active clients/branches in Instructions', async () => {
    mockClientFindMany.mockResolvedValue([
      { id: 'cli-1', name: 'Apex Client', code: 'APEX-01' },
    ]);
    mockBranchFindMany.mockResolvedValue([
      { id: 'br-1', name: 'Birmingham HQ', client: { name: 'Apex Client' } },
    ]);

    const buffer = await generateEmployeeTemplate();
    const wb = XLSX.read(buffer, { type: 'buffer' });

    expect(wb.SheetNames).toEqual(['Employees_Template', 'Instructions']);

    const sampleRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets['Employees_Template']
    );
    expect(sampleRows.length).toBe(2);
    expect(sampleRows[0].client).toBe('Apex Client');
    expect(sampleRows[0].branch).toBe('Birmingham HQ');

    const instructionsRows = XLSX.utils.sheet_to_json<string[]>(wb.Sheets['Instructions'], {
      header: 1,
    });
    const flatText = instructionsRows.flat().join(' ');
    expect(flatText).toContain('Birmingham HQ');
    expect(flatText).toContain('APEX-01');
  });

  it('imports valid rows, hashes passwords, normalizes dates, catches duplicates & errors', async () => {
    mockUserFindMany.mockResolvedValue([
      { email: 'existing@region.com', username: 'existinguser' },
    ]);
    mockClientFindMany.mockResolvedValue([
      { id: 'cli-1', name: 'Apex Client', code: 'APEX-01' },
    ]);
    mockBranchFindMany.mockResolvedValue([
      { id: 'br-1', name: 'Birmingham HQ', client_id: 'cli-1' },
    ]);

    let seq = 1;
    mockUserCreate.mockImplementation(async ({ data }: any) => ({
      id: `new-emp-${seq++}`,
      name: data.name,
      email: data.email,
      username: data.username,
      role: data.role,
      status: data.status,
      _savedData: data,
    }));

    const rows = [
      // Row 2: valid employee, UK date + Excel serial date (46032 -> 2026-01-10), branch inherits client
      {
        'Full Name': 'Oliver Grant',
        Email: '  OLIVER.GRANT@region.com ',
        Phone: '+447700900101',
        Password: 'StrongPassword1!',
        'Pay Rate (£/hr)': '£16.50',
        Username: 'ogrant',
        Position: 'Patrol Officer',
        date_of_birth: '15/06/1992',
        joining_date: 46032,
        weekly_hours: 40,
        break_minutes: 30,
        licence_number: 'SIA-999',
        branch: 'Birmingham HQ',
        role: 'employee',
        status: 'active',
      },
      // Row 3: valid manager with client code & boolean strings
      {
        name: 'Hannah Reid',
        email: 'hannah.reid@region.com',
        phone: '+447700900102',
        password: 'StrongPassword2!',
        pay_rate: 20,
        client: 'APEX-01',
        role: 'manager',
        managerial_access: 'yes',
        restrict_early_start: 'false',
        auto_checkout: 'no',
      },
      // Row 4: duplicate DB email + duplicate DB username
      {
        name: 'Existing User',
        email: 'existing@region.com',
        username: 'existinguser',
        phone: '+447700900103',
        password: 'StrongPassword3!',
        pay_rate: 15,
      },
      // Row 5: duplicate email in file
      {
        name: 'Duplicate File Row',
        email: 'oliver.grant@region.com',
        phone: '+447700900104',
        password: 'StrongPassword4!',
        pay_rate: 15,
      },
      // Row 6: invalid fields including disallowed role 'admin'
      {
        name: 'Bob',
        email: 'invalid-email',
        phone: '123',
        password: '123',
        pay_rate: 0,
        date_of_birth: '2026-02-31',
        branch: 'Unknown Branch',
        role: 'admin',
      },
      // Row 7: completely blank row (should be silently ignored)
      {
        name: '',
        email: '',
        phone: '',
        password: '',
        pay_rate: '',
      },
    ];

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Employees_Template');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const report = await importEmployeesFromExcel(buffer, 'mgr-1', undefined, 'req-123');

    expect(report.totalRows).toBe(5); // blank row ignored
    expect(report.importedCount).toBe(2);
    expect(report.failedCount).toBe(3);
    expect(report.created).toHaveLength(2);
    expect(report.errors).toHaveLength(3);

    // Check first created user payload
    const createCall1 = mockUserCreate.mock.calls[0][0].data;
    expect(createCall1.email).toBe('oliver.grant@region.com');
    expect(createCall1.branch_id).toBe('br-1');
    expect(createCall1.client_id).toBe('cli-1');
    expect(createCall1.date_of_birth).toBe('1992-06-15');
    expect(createCall1.joining_date).toBe('2026-01-10');
    expect(createCall1.id_number).toBe('SIA-999');
    expect(createCall1.hourly_rate).toBeUndefined();
    expect(createCall1.weekly_hours).toBeUndefined();
    expect(createCall1.break_minutes).toBeUndefined();
    expect(await bcrypt.compare('StrongPassword1!', createCall1.password_hash)).toBe(true);

    // Check second created user payload
    const createCall2 = mockUserCreate.mock.calls[1][0].data;
    expect(createCall2.role).toBe(Role.manager);
    expect(createCall2.managerial_access).toBe(true);
    expect(createCall2.restrict_early_start).toBe(false);
    expect(createCall2.auto_checkout).toBe(false);

    // Check errors
    const row4 = report.errors.find((e) => e.row === 4);
    expect(row4?.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('already exists'),
        expect.stringContaining('already taken'),
      ])
    );

    const row5 = report.errors.find((e) => e.row === 5);
    expect(row5?.errors[0]).toContain('first seen on row 2');

    const row6 = report.errors.find((e) => e.row === 6);
    expect(row6?.errors.length).toBeGreaterThanOrEqual(5);
    expect(row6?.errors.join(' ')).not.toContain('123'); // never echo raw password

    // Audit log contains request_id and zero passwords
    expect(mockRecordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'mgr-1',
        action: 'EMPLOYEES_IMPORTED',
        entity: 'users',
      })
    );
    const auditDetailsStr = JSON.stringify(mockRecordAuditLog.mock.calls[0][0].details);
    expect(auditDetailsStr).toContain('req-123');
    expect(auditDetailsStr).not.toContain('StrongPassword');
  });

  it('rejects empty sheets with AppError EMPTY_SHEET', async () => {
    const ws = XLSX.utils.aoa_to_sheet([['name', 'email', 'phone', 'password', 'pay_rate']]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Employees_Template');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    await expect(importEmployeesFromExcel(buffer, 'mgr-1')).rejects.toMatchObject({
      code: 'EMPTY_SHEET',
      statusCode: 400,
    });
  });
});
