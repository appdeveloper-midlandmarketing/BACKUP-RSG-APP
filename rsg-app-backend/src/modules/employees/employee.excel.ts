import bcrypt from 'bcrypt';
import { Request } from 'express';
import { Prisma, Role, UserStatus } from '@prisma/client';
import * as XLSX from 'xlsx';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { recordAuditLog } from '../../utils/audit';
import { USER_SELECT_SAFE } from './employee.service';
import { ExportEmployeesQuery } from './employee.validation';

const MAX_IMPORT_ROWS = 500;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EXPORT_HEADERS = [
  'Employee ID',
  'Full Name',
  'Email',
  'Phone',
  'Username',
  'Position',
  'Role',
  'Status',
  'Pay Rate (£/hr)',
  'Weekly Hours',
  'Monthly Hours',
  'Break Minutes',
  'Company / Client',
  'Branch',
  'Date of Birth',
  'Address',
  'Joining Date',
  'Licence Number',
  'ID Number',
  'Licence Expiry Date',
  'BRP Expiry Date',
  'Managerial Access',
  'Restrict Early Start',
  'Auto Checkout',
  'Created At (UTC)',
];

const TEMPLATE_HEADERS = [
  'name',
  'email',
  'phone',
  'password',
  'pay_rate',
  'username',
  'position',
  'date_of_birth',
  'address',
  'weekly_hours',
  'monthly_hours',
  'break_minutes',
  'joining_date',
  'licence_number',
  'id_number',
  'licence_expiry_date',
  'brp_expiry_date',
  'client',
  'branch',
  'role',
  'status',
  'managerial_access',
  'restrict_early_start',
  'auto_checkout',
];

export interface EmployeeImportRowError {
  row: number;
  name?: string;
  email?: string;
  errors: string[];
}

export interface EmployeeImportCreatedItem {
  row: number;
  id: string;
  name: string;
  email: string;
  username: string | null;
  role: Role;
  status: UserStatus;
}

export interface EmployeeImportReport {
  totalRows: number;
  importedCount: number;
  failedCount: number;
  created: EmployeeImportCreatedItem[];
  errors: EmployeeImportRowError[];
}

/**
 * Normalizes a header key to snake_case alphanumeric for forgiving Excel column matching.
 */
function normalizeHeaderKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Builds a normalized lookup object for a single parsed Excel row.
 * Prefers non-empty values if multiple columns normalize to the same key.
 */
function normalizeRow(raw: Record<string, unknown>): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    const normKey = normalizeHeaderKey(k);
    if (!normKey) continue;
    const hasExistingValue =
      normKey in normalized &&
      normalized[normKey] !== undefined &&
      normalized[normKey] !== null &&
      String(normalized[normKey]).trim() !== '';
    const hasNewValue = v !== undefined && v !== null && String(v).trim() !== '';
    if (!hasExistingValue && (hasNewValue || !(normKey in normalized))) {
      normalized[normKey] = v;
    }
  }
  return normalized;
}

/**
 * Picks the first non-empty cell value matching any of the candidate normalized keys.
 */
function pickCell(row: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    const val = row[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return val;
    }
  }
  return undefined;
}

/**
 * Converts a cell value to a trimmed string, preserving numeric values cleanly.
 */
function cellToString(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    return formatUtcDate(val);
  }
  return String(val).trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUtcDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Parses an Excel cell into a YYYY-MM-DD plain date string.
 * Supports Date objects, Excel serial numbers, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, and ISO timestamps.
 */
function parseExcelDate(
  val: unknown,
  fieldLabel: string
): { value: string | null; error?: string } {
  if (val === undefined || val === null || String(val).trim() === '') {
    return { value: null };
  }

  if (val instanceof Date) {
    if (isNaN(val.getTime())) {
      return { value: null, error: `${fieldLabel} is not a valid date` };
    }
    return { value: formatUtcDate(val) };
  }

  if (typeof val === 'number' && Number.isFinite(val)) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && isValidCalendarDate(parsed.y, parsed.m, parsed.d)) {
      return { value: `${parsed.y}-${pad2(parsed.m)}-${pad2(parsed.d)}` };
    }
    return {
      value: null,
      error: `${fieldLabel} '${val}' is not a valid date (expected YYYY-MM-DD)`,
    };
  }

  const str = String(val).trim();

  // ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm...
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(str);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return { value: `${y}-${pad2(m)}-${pad2(d)}` };
    }
    return {
      value: null,
      error: `${fieldLabel} '${str}' is not a valid calendar date`,
    };
  }

  // UK format DD/MM/YYYY or DD-MM-YYYY
  const ukMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (ukMatch) {
    const d = Number(ukMatch[1]);
    const m = Number(ukMatch[2]);
    const y = Number(ukMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return { value: `${y}-${pad2(m)}-${pad2(d)}` };
    }
    return {
      value: null,
      error: `${fieldLabel} '${str}' is not a valid calendar date`,
    };
  }

  return {
    value: null,
    error: `${fieldLabel} '${str}' has an invalid format (expected YYYY-MM-DD)`,
  };
}

/**
 * Parses an optional boolean cell value (true/false, yes/no, 1/0, y/n).
 */
function parseExcelBoolean(
  val: unknown,
  defaultValue: boolean,
  fieldLabel: string
): { value: boolean; error?: string } {
  if (val === undefined || val === null || String(val).trim() === '') {
    return { value: defaultValue };
  }
  if (typeof val === 'boolean') {
    return { value: val };
  }
  if (typeof val === 'number') {
    if (val === 1) return { value: true };
    if (val === 0) return { value: false };
  }
  const s = String(val).trim().toLowerCase();
  if (['true', 'yes', 'y', '1'].includes(s)) return { value: true };
  if (['false', 'no', 'n', '0'].includes(s)) return { value: false };

  return {
    value: defaultValue,
    error: `${fieldLabel} '${val}' is invalid (expected true/false or yes/no)`,
  };
}

/**
 * Parses a numeric cell value, tolerating currency symbols (£, $) and thousands commas.
 */
function parseExcelNumber(val: unknown): number | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : NaN;
  }
  const cleaned = String(val).trim().replace(/^[£$€]\s*/, '').replace(/,/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

/**
 * Checks whether an entire raw worksheet row has no populated cells.
 */
function isRowEmpty(raw: Record<string, unknown>): boolean {
  return Object.values(raw).every(
    (v) => v === undefined || v === null || String(v).trim() === ''
  );
}

/**
 * Exports matching employees (excluding admins) into a formatted Excel (.xlsx) workbook buffer.
 */
export async function exportEmployeesExcel(
  query: ExportEmployeesQuery,
  managerId?: string,
  req?: Request
): Promise<{ buffer: Buffer; filename: string; count: number }> {
  const { search, branch_id, client_id, status, role, position } = query;

  const where: Prisma.UserWhereInput = {};
  if (branch_id) where.branch_id = branch_id;
  if (client_id) where.client_id = client_id;
  if (status) where.status = status;
  if (role && role !== Role.admin) {
    where.role = role;
  } else {
    where.role = { not: Role.admin };
  }
  if (position) where.position = { contains: position };

  if (search) {
    where.OR = [
      { name: { contains: search } },
      { email: { contains: search } },
      { phone: { contains: search } },
      { username: { contains: search } },
      { position: { contains: search } },
      { licence_number: { contains: search } },
      { id_number: { contains: search } },
    ];
  }

  const employees = await prisma.user.findMany({
    where,
    orderBy: { created_at: 'desc' },
    select: USER_SELECT_SAFE,
  });

  const rows = employees.map((emp: any) => ({
    'Employee ID': emp.id,
    'Full Name': emp.name,
    Email: emp.email,
    Phone: emp.phone || '',
    Username: emp.username || '',
    Position: emp.position || '',
    Role: emp.role,
    Status: emp.status,
    'Pay Rate (£/hr)':
      emp.hourly_rate !== null && emp.hourly_rate !== undefined
        ? Number(emp.hourly_rate)
        : '',
    'Weekly Hours': emp.weekly_hours ?? '',
    'Monthly Hours': emp.monthly_hours ?? '',
    'Break Minutes': emp.break_minutes ?? '',
    'Company / Client': emp.client?.name || '',
    Branch: emp.branch?.name || '',
    'Date of Birth': emp.date_of_birth || '',
    Address: emp.address || '',
    'Joining Date': emp.joining_date || '',
    'Licence Number': emp.licence_number || '',
    'ID Number': emp.id_number || '',
    'Licence Expiry Date': emp.licence_expiry_date || '',
    'BRP Expiry Date': emp.brp_expiry_date || '',
    'Managerial Access': emp.managerial_access ? 'Yes' : 'No',
    'Restrict Early Start': emp.restrict_early_start ? 'Yes' : 'No',
    'Auto Checkout': emp.auto_checkout ? 'Yes' : 'No',
    'Created At (UTC)':
      emp.created_at instanceof Date
        ? emp.created_at.toISOString()
        : String(emp.created_at || ''),
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows, { header: EXPORT_HEADERS });
  worksheet['!cols'] = [
    { wch: 36 }, // Employee ID
    { wch: 24 }, // Full Name
    { wch: 28 }, // Email
    { wch: 18 }, // Phone
    { wch: 16 }, // Username
    { wch: 20 }, // Position
    { wch: 12 }, // Role
    { wch: 12 }, // Status
    { wch: 15 }, // Pay Rate
    { wch: 14 }, // Weekly Hours
    { wch: 14 }, // Monthly Hours
    { wch: 14 }, // Break Minutes
    { wch: 26 }, // Company / Client
    { wch: 26 }, // Branch
    { wch: 14 }, // Date of Birth
    { wch: 32 }, // Address
    { wch: 14 }, // Joining Date
    { wch: 20 }, // Licence Number
    { wch: 18 }, // ID Number
    { wch: 18 }, // Licence Expiry Date
    { wch: 16 }, // BRP Expiry Date
    { wch: 18 }, // Managerial Access
    { wch: 20 }, // Restrict Early Start
    { wch: 14 }, // Auto Checkout
    { wch: 24 }, // Created At
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Employees');

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const filename = `employees-${new Date().toISOString().slice(0, 10)}.xlsx`;

  await recordAuditLog({
    userId: managerId,
    action: 'EMPLOYEES_EXPORTED',
    entity: 'users',
    details: {
      exportedCount: employees.length,
      filters: {
        search: search || null,
        branch_id: branch_id || null,
        client_id: client_id || null,
        status: status || null,
        role: role || null,
        position: position || null,
      },
    },
    req,
  });

  return { buffer, filename, count: employees.length };
}

/**
 * Generates a pre-formatted Excel (.xlsx) template for bulk employee creation,
 * including a second Instructions sheet listing valid fields plus current active Clients & Branches.
 */
export async function generateEmployeeTemplate(): Promise<Buffer> {
  const [clients, branches] = await Promise.all([
    prisma.client.findMany({
      where: { status: 'active' },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
      take: 100,
    }),
    prisma.branch.findMany({
      where: { is_active: true, deleted_at: null },
      select: {
        id: true,
        name: true,
        client: { select: { name: true } },
      },
      orderBy: { name: 'asc' },
      take: 100,
    }),
  ]);

  const sampleClient = clients[0]?.name || '';
  const sampleBranch = branches[0]?.name || '';

  const sampleRows = [
    {
      name: 'Oliver Grant',
      email: 'oliver.grant@region.com',
      phone: '+447700900101',
      password: 'ChangeMe2026!',
      pay_rate: 15.5,
      username: 'ogrant',
      position: 'Security Officer',
      date_of_birth: '1991-04-12',
      address: '14 High Street, Birmingham, B1 1AA',
      weekly_hours: 40,
      monthly_hours: 160,
      break_minutes: 30,
      joining_date: '2026-01-15',
      licence_number: '1000123456789001',
      id_number: 'SIA-00101',
      licence_expiry_date: '2028-06-30',
      brp_expiry_date: '',
      client: sampleClient,
      branch: sampleBranch,
      role: 'employee',
      status: 'active',
      managerial_access: 'false',
      restrict_early_start: 'true',
      auto_checkout: 'true',
    },
    {
      name: 'Hannah Reid',
      email: 'hannah.reid@region.com',
      phone: '+447700900102',
      password: 'ChangeMe2026!',
      pay_rate: 18.0,
      username: 'hreid',
      position: 'Site Supervisor',
      date_of_birth: '1988-09-23',
      address: '28 Station Road, Coventry, CV1 2FL',
      weekly_hours: 42,
      monthly_hours: 168,
      break_minutes: 30,
      joining_date: '2026-02-01',
      licence_number: '1000123456789002',
      id_number: 'SIA-00102',
      licence_expiry_date: '2028-11-15',
      brp_expiry_date: '2027-12-31',
      client: sampleClient,
      branch: sampleBranch,
      role: 'manager',
      status: 'active',
      managerial_access: 'true',
      restrict_early_start: 'true',
      auto_checkout: 'true',
    },
  ];

  const templateWs = XLSX.utils.json_to_sheet(sampleRows, { header: TEMPLATE_HEADERS });
  templateWs['!cols'] = [
    { wch: 22 }, // name
    { wch: 28 }, // email
    { wch: 18 }, // phone
    { wch: 18 }, // password
    { wch: 12 }, // pay_rate
    { wch: 16 }, // username
    { wch: 20 }, // position
    { wch: 14 }, // date_of_birth
    { wch: 34 }, // address
    { wch: 14 }, // weekly_hours
    { wch: 14 }, // monthly_hours
    { wch: 14 }, // break_minutes
    { wch: 14 }, // joining_date
    { wch: 20 }, // licence_number
    { wch: 16 }, // id_number
    { wch: 18 }, // licence_expiry_date
    { wch: 16 }, // brp_expiry_date
    { wch: 26 }, // client
    { wch: 26 }, // branch
    { wch: 12 }, // role
    { wch: 12 }, // status
    { wch: 18 }, // managerial_access
    { wch: 20 }, // restrict_early_start
    { wch: 14 }, // auto_checkout
  ];

  // Sheet 2: Instructions & reference lists
  const instructionRows: (string | number)[][] = [
    ['REGION SECURITY GUARDING - BULK EMPLOYEE UPLOAD GUIDE'],
    ['Fill out the "Employees_Template" sheet and upload it via the Employees page -> Import Excel.'],
    ['Delete or replace the two sample rows before uploading your real employees.'],
    [],
    ['Column', 'Required?', 'Format / Accepted Values', 'Notes'],
    ['name', 'Required', 'Text (4-100 characters)', 'Employee full name'],
    ['email', 'Required', 'Valid unique email', 'Must not already exist in RSG or repeat in file'],
    ['phone', 'Required', 'Text (min 5 characters)', 'e.g. +447700900101'],
    ['password', 'Required', 'Text (min 8 characters)', 'Initial login password (stored securely hashed)'],
    ['pay_rate', 'Required', 'Positive number', 'Hourly pay rate in GBP (e.g. 15.50)'],
    ['username', 'Optional', 'Unique text (min 3 chars)', 'Must be unique if provided'],
    ['position', 'Optional', 'Text', 'Job title / designation (e.g. Security Officer)'],
    ['date_of_birth', 'Optional', 'YYYY-MM-DD or DD/MM/YYYY', 'Date of birth'],
    ['address', 'Optional', 'Text', 'Residential address'],
    ['weekly_hours', 'Optional', 'Positive number', 'Contracted weekly working hours (e.g. 40)'],
    ['monthly_hours', 'Optional', 'Positive number', 'Contracted monthly hours (e.g. 160)'],
    ['break_minutes', 'Optional', 'Whole number (0-480)', 'Allowed break minutes per shift'],
    ['joining_date', 'Optional', 'YYYY-MM-DD or DD/MM/YYYY', 'Start date'],
    ['licence_number', 'Optional', 'Text', 'SIA licence number'],
    ['id_number', 'Optional', 'Text', 'Internal employee/SIA ID (defaults to licence_number if blank)'],
    ['licence_expiry_date', 'Optional', 'YYYY-MM-DD or DD/MM/YYYY', 'SIA licence expiry date'],
    ['brp_expiry_date', 'Optional', 'YYYY-MM-DD or DD/MM/YYYY', 'BRP expiry date (leave blank if N/A)'],
    ['client', 'Optional', 'Client Name, Code, or ID', 'Leave blank to auto-inherit from branch or leave unassigned'],
    ['branch', 'Optional', 'Branch Name or ID', 'Must match an existing branch if provided'],
    ['role', 'Optional', 'employee | manager', 'Defaults to employee'],
    ['status', 'Optional', 'active | suspended', 'Defaults to active'],
    ['managerial_access', 'Optional', 'true/false or yes/no', 'Defaults to false'],
    ['restrict_early_start', 'Optional', 'true/false or yes/no', 'Defaults to true'],
    ['auto_checkout', 'Optional', 'true/false or yes/no', 'Defaults to true'],
    [],
    ['ACTIVE BRANCHES IN SYSTEM (Use exact Name or ID in the "branch" column)'],
    ['Branch Name', 'Client Name', 'Branch ID'],
    ...branches.map((b) => [b.name, b.client?.name || '', b.id]),
    [],
    ['ACTIVE CLIENTS IN SYSTEM (Use exact Name, Code, or ID in the "client" column)'],
    ['Client Name', 'Client Code', 'Client ID'],
    ...clients.map((c) => [c.name, c.code, c.id]),
  ];

  const instructionsWs = XLSX.utils.aoa_to_sheet(instructionRows);
  instructionsWs['!cols'] = [{ wch: 24 }, { wch: 26 }, { wch: 36 }, { wch: 52 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, templateWs, 'Employees_Template');
  XLSX.utils.book_append_sheet(workbook, instructionsWs, 'Instructions');

  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/**
 * Bulk-imports new employees from an uploaded Excel (.xlsx / .xls) file.
 * Validates every row individually, rejects duplicates (against DB and within file),
 * creates all valid employees with bcrypt-hashed passwords, and returns a detailed report.
 */
export async function importEmployeesFromExcel(
  fileBuffer: Buffer,
  managerId: string,
  req?: Request,
  requestId?: string
): Promise<EmployeeImportReport> {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(fileBuffer, { type: 'buffer', cellDates: true });
  } catch {
    throw new AppError('INVALID_EXCEL_FILE', 'Unable to parse uploaded Excel file', 400);
  }

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new AppError('EMPTY_WORKBOOK', 'Excel file contains no worksheets', 400);
  }

  const worksheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
  });

  // Preserve original 1-based Excel row numbers while skipping blank trailing rows
  const indexedRows = rawRows
    .map((raw, idx) => ({ raw, rowNumber: idx + 2 }))
    .filter(({ raw }) => !isRowEmpty(raw));

  if (indexedRows.length === 0) {
    throw new AppError('EMPTY_SHEET', 'No employee rows found in the Excel worksheet', 400);
  }

  if (indexedRows.length > MAX_IMPORT_ROWS) {
    throw new AppError(
      'TOO_MANY_ROWS',
      `A maximum of ${MAX_IMPORT_ROWS} employee rows can be imported per file (found ${indexedRows.length})`,
      400
    );
  }

  // Preload lookup maps for fast validation
  const [existingUsers, allClients, allBranches] = await Promise.all([
    prisma.user.findMany({
      select: { email: true, username: true },
    }),
    prisma.client.findMany({
      select: { id: true, name: true, code: true },
    }),
    prisma.branch.findMany({
      where: { deleted_at: null },
      select: { id: true, name: true, client_id: true },
    }),
  ]);

  const existingEmails = new Set<string>();
  const existingUsernames = new Set<string>();
  for (const u of existingUsers) {
    if (u.email) existingEmails.add(u.email.toLowerCase());
    if (u.username) existingUsernames.add(u.username.toLowerCase());
  }

  const clientMap = new Map<string, string>();
  for (const c of allClients) {
    clientMap.set(c.id.toLowerCase(), c.id);
    clientMap.set(c.code.toLowerCase().trim(), c.id);
    clientMap.set(c.name.toLowerCase().trim(), c.id);
  }

  const branchMap = new Map<string, { id: string; client_id: string | null }>();
  for (const b of allBranches) {
    branchMap.set(b.id.toLowerCase(), { id: b.id, client_id: b.client_id });
    branchMap.set(b.name.toLowerCase().trim(), { id: b.id, client_id: b.client_id });
  }

  const seenEmailsInFile = new Map<string, number>();
  const seenUsernamesInFile = new Map<string, number>();

  const errors: EmployeeImportRowError[] = [];
  const validRows: Array<{
    rowNumber: number;
    passwordPlain: string;
    data: Omit<Prisma.UserUncheckedCreateInput, 'password_hash'>;
  }> = [];

  for (const { raw, rowNumber } of indexedRows) {
    const row = normalizeRow(raw);
    const rowErrors: string[] = [];

    const name = cellToString(pickCell(row, ['name', 'full_name', 'employee_name', 'officer_name']));
    const emailRaw = cellToString(pickCell(row, ['email', 'email_address']));
    const email = emailRaw.toLowerCase().replace(/\s+/g, '');
    const phone = cellToString(pickCell(row, ['phone', 'phone_number', 'mobile', 'contact_number']));
    const password = cellToString(pickCell(row, ['password', 'initial_password']));
    const username = cellToString(pickCell(row, ['username', 'user_name']));
    const position = cellToString(pickCell(row, ['position', 'designation', 'job_title']));
    const address = cellToString(pickCell(row, ['address', 'residential_address']));
    const licenceNumber = cellToString(
      pickCell(row, ['licence_number', 'license_number', 'sia_licence_number', 'sia_number'])
    );
    const idNumber = cellToString(pickCell(row, ['id_number', 'employee_code']));

    // Required: Name
    if (!name || name.length < 4) {
      rowErrors.push('Name is required and must be at least 4 characters');
    } else if (name.length > 100) {
      rowErrors.push('Name must not exceed 100 characters');
    }

    // Required: Email
    if (!email || !EMAIL_REGEX.test(email)) {
      rowErrors.push('A valid email address is required');
    } else if (existingEmails.has(email)) {
      rowErrors.push(`Email '${email}' already exists`);
    } else if (seenEmailsInFile.has(email)) {
      rowErrors.push(
        `Duplicate email '${email}' in uploaded file (first seen on row ${seenEmailsInFile.get(email)})`
      );
    }

    // Required: Phone
    if (!phone || phone.length < 5) {
      rowErrors.push('Phone number is required and must be at least 5 characters');
    }

    // Required: Password (never echo raw password in errors)
    if (!password || password.length < 8) {
      rowErrors.push('Password is required and must be at least 8 characters');
    } else if (password.length > 100) {
      rowErrors.push('Password must not exceed 100 characters');
    }

    // Optional: Username
    let normalizedUsername: string | null = null;
    if (username) {
      if (username.length < 3) {
        rowErrors.push('Username must be at least 3 characters');
      } else {
        const lowerUsername = username.toLowerCase();
        if (existingUsernames.has(lowerUsername)) {
          rowErrors.push(`Username '${username}' is already taken`);
        } else if (seenUsernamesInFile.has(lowerUsername)) {
          rowErrors.push(
            `Duplicate username '${username}' in uploaded file (first seen on row ${seenUsernamesInFile.get(lowerUsername)})`
          );
        } else {
          normalizedUsername = username;
        }
      }
    }

    // Required: Pay Rate / Hourly Rate
    const payRateRaw = pickCell(row, [
      'pay_rate',
      'hourly_rate',
      'pay_rate_hr',
      'pay_rate_gbp',
      'rate',
    ]);
    const payRate = parseExcelNumber(payRateRaw);
    if (payRate === null || Number.isNaN(payRate) || payRate <= 0) {
      rowErrors.push('Pay rate is required and must be a positive number');
    }

    // Optional numeric fields
    const weeklyHoursRaw = pickCell(row, ['weekly_hours', 'weekly_working_hours']);
    const weeklyHours = parseExcelNumber(weeklyHoursRaw);
    if (weeklyHours !== null && (Number.isNaN(weeklyHours) || weeklyHours <= 0)) {
      rowErrors.push('Weekly hours must be a positive number');
    }

    const monthlyHoursRaw = pickCell(row, ['monthly_hours']);
    const monthlyHours = parseExcelNumber(monthlyHoursRaw);
    if (monthlyHours !== null && (Number.isNaN(monthlyHours) || monthlyHours <= 0)) {
      rowErrors.push('Monthly hours must be a positive number');
    }

    const breakMinutesRaw = pickCell(row, ['break_minutes', 'break_time']);
    const breakMinutes = parseExcelNumber(breakMinutesRaw);
    if (
      breakMinutes !== null &&
      (Number.isNaN(breakMinutes) ||
        !Number.isInteger(breakMinutes) ||
        breakMinutes < 0 ||
        breakMinutes > 480)
    ) {
      rowErrors.push('Break minutes must be a whole number between 0 and 480');
    }

    // Optional date fields
    const dobParsed = parseExcelDate(
      pickCell(row, ['date_of_birth', 'dob']),
      'Date of birth'
    );
    if (dobParsed.error) rowErrors.push(dobParsed.error);

    const joiningParsed = parseExcelDate(
      pickCell(row, ['joining_date', 'join_date', 'start_date']),
      'Joining date'
    );
    if (joiningParsed.error) rowErrors.push(joiningParsed.error);

    const licenceExpParsed = parseExcelDate(
      pickCell(row, ['licence_expiry_date', 'license_expiry_date', 'licence_expiry']),
      'Licence expiry date'
    );
    if (licenceExpParsed.error) rowErrors.push(licenceExpParsed.error);

    const brpExpParsed = parseExcelDate(
      pickCell(row, ['brp_expiry_date', 'brp_expiry']),
      'BRP expiry date'
    );
    if (brpExpParsed.error) rowErrors.push(brpExpParsed.error);

    // Optional Client & Branch resolution
    const clientRef = cellToString(
      pickCell(row, ['client', 'company', 'company_client', 'client_id', 'client_name_or_id'])
    );
    let resolvedClientId: string | null = null;
    if (clientRef) {
      const matched = clientMap.get(clientRef.toLowerCase());
      if (!matched) {
        rowErrors.push(`Client '${clientRef}' not found`);
      } else {
        resolvedClientId = matched;
      }
    }

    const branchRef = cellToString(
      pickCell(row, ['branch', 'branch_id', 'branch_name', 'branch_name_or_id'])
    );
    let resolvedBranchId: string | null = null;
    if (branchRef) {
      const matched = branchMap.get(branchRef.toLowerCase());
      if (!matched) {
        rowErrors.push(`Branch '${branchRef}' not found`);
      } else {
        resolvedBranchId = matched.id;
        if (!resolvedClientId && matched.client_id) {
          resolvedClientId = matched.client_id;
        }
      }
    }

    // Role (only employee or manager allowed)
    const roleRaw = cellToString(pickCell(row, ['role'])).toLowerCase();
    let role: Role = Role.employee;
    if (roleRaw) {
      if (roleRaw === 'employee' || roleRaw === 'guard') {
        role = Role.employee;
      } else if (roleRaw === 'manager') {
        role = Role.manager;
      } else {
        rowErrors.push(`Invalid role '${roleRaw}' (expected 'employee' or 'manager')`);
      }
    }

    // Status
    const statusRaw = cellToString(pickCell(row, ['status'])).toLowerCase();
    let status: UserStatus = UserStatus.active;
    if (statusRaw) {
      if (statusRaw === 'active') {
        status = UserStatus.active;
      } else if (statusRaw === 'suspended') {
        status = UserStatus.suspended;
      } else {
        rowErrors.push(`Invalid status '${statusRaw}' (expected 'active' or 'suspended')`);
      }
    }

    // Boolean settings
    const managerialParsed = parseExcelBoolean(
      pickCell(row, ['managerial_access']),
      false,
      'Managerial access'
    );
    if (managerialParsed.error) rowErrors.push(managerialParsed.error);

    const restrictEarlyParsed = parseExcelBoolean(
      pickCell(row, ['restrict_early_start']),
      true,
      'Restrict early start'
    );
    if (restrictEarlyParsed.error) rowErrors.push(restrictEarlyParsed.error);

    const autoCheckoutParsed = parseExcelBoolean(
      pickCell(row, ['auto_checkout']),
      true,
      'Auto checkout'
    );
    if (autoCheckoutParsed.error) rowErrors.push(autoCheckoutParsed.error);

    if (rowErrors.length > 0) {
      errors.push({
        row: rowNumber,
        name: name || undefined,
        email: email || undefined,
        errors: rowErrors,
      });
      continue;
    }

    // Mark email & username seen so later duplicate rows in the same file are rejected
    seenEmailsInFile.set(email, rowNumber);
    if (normalizedUsername) {
      seenUsernamesInFile.set(normalizedUsername.toLowerCase(), rowNumber);
    }

    validRows.push({
      rowNumber,
      passwordPlain: password,
      data: {
        name,
        email,
        phone,
        username: normalizedUsername,
        position: position || null,
        address: address || null,
        date_of_birth: dobParsed.value,
        hourly_rate: new Prisma.Decimal(payRate!),
        weekly_hours: weeklyHours !== null ? weeklyHours : null,
        monthly_hours: monthlyHours !== null ? monthlyHours : null,
        break_minutes: breakMinutes !== null ? breakMinutes : null,
        joining_date: joiningParsed.value,
        licence_number: licenceNumber || null,
        id_number: idNumber || licenceNumber || null,
        licence_expiry_date: licenceExpParsed.value,
        brp_expiry_date: brpExpParsed.value,
        client_id: resolvedClientId,
        branch_id: resolvedBranchId,
        role,
        status,
        managerial_access: managerialParsed.value,
        restrict_early_start: restrictEarlyParsed.value,
        auto_checkout: autoCheckoutParsed.value,
      },
    });
  }

  // Hash passwords & persist valid rows
  const created: EmployeeImportCreatedItem[] = [];
  const saltRounds = 10;

  for (const item of validRows) {
    try {
      const passwordHash = await bcrypt.hash(item.passwordPlain, saltRounds);
      const user = await prisma.user.create({
        data: {
          ...item.data,
          password_hash: passwordHash,
        },
        select: {
          id: true,
          name: true,
          email: true,
          username: true,
          role: true,
          status: true,
        },
      });
      created.push({
        row: item.rowNumber,
        id: user.id,
        name: user.name,
        email: user.email,
        username: user.username,
        role: user.role,
        status: user.status,
      });
    } catch (err: any) {
      // Handle concurrent unique constraint conflict gracefully without aborting remaining rows
      if (err?.code === 'P2002') {
        errors.push({
          row: item.rowNumber,
          name: item.data.name,
          email: item.data.email,
          errors: ['Duplicate email or username already exists'],
        });
      } else {
        errors.push({
          row: item.rowNumber,
          name: item.data.name,
          email: item.data.email,
          errors: ['Failed to save employee record'],
        });
      }
    }
  }

  // Sort errors by Excel row number for easy reading
  errors.sort((a, b) => a.row - b.row);

  if (created.length > 0) {
    await recordAuditLog({
      userId: managerId,
      action: 'EMPLOYEES_IMPORTED',
      entity: 'users',
      details: {
        request_id: requestId || null,
        totalRows: indexedRows.length,
        importedCount: created.length,
        failedCount: errors.length,
        importedEmails: created.map((c) => c.email),
      },
      req,
    });
  }

  return {
    totalRows: indexedRows.length,
    importedCount: created.length,
    failedCount: errors.length,
    created,
    errors,
  };
}
