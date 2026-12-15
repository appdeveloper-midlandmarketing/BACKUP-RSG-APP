import * as XLSX from 'xlsx';
import request from 'supertest';
import jsonwebtoken from 'jsonwebtoken';
import { env } from '../../config/env';

// ──────────────────────────────────────────────────────────────────────────
// Capture PDFKit text output to verify "Approved hours only" & redaction
// ──────────────────────────────────────────────────────────────────────────
const capturedPdfText: string[] = [];

jest.mock('pdfkit', () => {
  const { EventEmitter } = require('events');
  return class MockPDFDocument extends EventEmitter {
    page = { width: 595.28, height: 841.89 };
    y = 40;
    rect() {
      return this;
    }
    fill() {
      return this;
    }
    fillAndStroke() {
      return this;
    }
    moveDown(lines = 1) {
      this.y += lines * 14;
      return this;
    }
    fillColor() {
      return this;
    }
    font() {
      return this;
    }
    fontSize() {
      return this;
    }
    strokeColor() {
      return this;
    }
    lineWidth() {
      return this;
    }
    moveTo() {
      return this;
    }
    lineTo() {
      return this;
    }
    stroke() {
      return this;
    }
    roundedRect() {
      return this;
    }
    addPage() {
      this.y = 40;
      return this;
    }
    text(str: string, _x?: any, yPos?: number) {
      if (typeof str === 'string') {
        capturedPdfText.push(str);
      }
      if (typeof yPos === 'number') {
        this.y = yPos + 14;
      } else {
        this.y += 14;
      }
      return this;
    }
    end() {
      this.emit('data', Buffer.from('%PDF-1.4-MOCK'));
      this.emit('end');
    }
  };
});

// ──────────────────────────────────────────────────────────────────────────
// Dynamic current-month dates (Europe/London) so dashboard, summary & report align
// ──────────────────────────────────────────────────────────────────────────
const now = new Date();
const utcYear = now.getUTCFullYear();
const utcMonthIdx = now.getUTCMonth();
const monthPrefix = `${utcYear}-${String(utcMonthIdx + 1).padStart(2, '0')}`;
const todayLondon = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(now);
const todayDayNum = todayLondon.startsWith(monthPrefix) ? todayLondon.slice(8, 10) : '01';
const approvedDay1 = `${monthPrefix}-${todayDayNum}`;
const approvedDay2 = `${monthPrefix}-${todayDayNum === '02' ? '03' : '02'}`;
const pendingDay1 = `${monthPrefix}-${todayDayNum === '15' ? '14' : '15'}`;
const pendingDay2 = `${monthPrefix}-${todayDayNum === '16' ? '17' : '16'}`;

const mockStore = {
  clients: [
    {
      id: 'client-1',
      name: 'Acme Logistics UK',
      code: 'ACME-001',
      contact_name: 'Jane Client',
      contact_email: 'client1@acme.co.uk',
      status: 'active',
      portal_access: true,
    },
    {
      id: 'client-2',
      name: 'Riverton Properties',
      code: 'RIV-002',
      contact_name: 'Other Client',
      contact_email: 'client2@riverton.co.uk',
      status: 'active',
      portal_access: true,
    },
  ],
  branches: [
    {
      id: 'branch-1',
      client_id: 'client-1',
      name: 'Acme Depot North',
      address: '10 Dock Road, London',
      lat: 51.5,
      lng: -0.1,
      radius_m: 150,
      timezone: 'Europe/London',
      is_active: true,
      deleted_at: null,
    },
    {
      id: 'branch-2',
      client_id: 'client-2',
      name: 'Riverton Tower',
      address: '99 High Street, Manchester',
      lat: 53.48,
      lng: -2.24,
      radius_m: 150,
      timezone: 'Europe/London',
      is_active: true,
      deleted_at: null,
    },
  ],
  users: [
    {
      id: 'guard-1',
      name: 'John Approved',
      phone: '+447700900111',
      hourly_rate: 19.5,
      id_number: 'ID-445566',
      licence_number: 'SIA-998877',
    },
    {
      id: 'guard-2',
      name: 'Alice Pending',
      phone: '+447700900222',
      hourly_rate: 21.0,
      id_number: 'ID-778899',
      licence_number: 'SIA-112233',
    },
  ],
  timesheets: [
    {
      id: 'ts-week1-approved',
      branch_id: 'branch-1',
      user_id: 'guard-1',
      status: 'approved',
    },
    {
      id: 'ts-week1-locked',
      branch_id: 'branch-1',
      user_id: 'guard-1',
      status: 'locked',
    },
    {
      id: 'ts-week2-submitted',
      branch_id: 'branch-1',
      user_id: 'guard-2',
      status: 'submitted',
    },
    {
      id: 'ts-other-client',
      branch_id: 'branch-2',
      user_id: 'guard-1',
      status: 'approved',
    },
  ],
  timesheetDays: [
    {
      id: 'td-approved-1',
      timesheet_id: 'ts-week1-approved',
      work_date: approvedDay1,
      shift_name: 'Day Gate Shift',
      actual_check_in: '08:00',
      actual_check_out: '16:00',
      is_corrected: true,
      corrected_check_in: '08:00',
      corrected_check_out: '16:30',
      actual_check_in_utc: new Date(`${approvedDay1}T08:00:00.000Z`),
      actual_check_out_utc: new Date(`${approvedDay1}T16:30:00.000Z`),
      actual_hours: 8.0,
      attendance_id: 'att-approved-1',
      // Sensitive fields that MUST NEVER reach client responses
      reason: 'Clock-in GPS delay - internal manager correction reason',
      is_leave_day: false,
      leave_type: 'sick_leave_private_note',
    },
    {
      id: 'td-locked-2',
      timesheet_id: 'ts-week1-locked',
      work_date: approvedDay2,
      shift_name: 'Lobby Cover',
      actual_check_in: '09:00',
      actual_check_out: '17:00',
      is_corrected: false,
      corrected_check_in: null,
      corrected_check_out: null,
      actual_check_in_utc: new Date(`${approvedDay2}T09:00:00.000Z`),
      actual_check_out_utc: new Date(`${approvedDay2}T17:00:00.000Z`),
      actual_hours: 7.5,
      attendance_id: 'att-locked-2',
      reason: 'Private leave/correction note',
      is_leave_day: false,
      leave_type: null,
    },
    {
      id: 'td-submitted-3',
      timesheet_id: 'ts-week2-submitted',
      work_date: pendingDay1,
      shift_name: 'Perimeter Patrol',
      actual_check_in: '10:00',
      actual_check_out: '15:00',
      is_corrected: false,
      corrected_check_in: null,
      corrected_check_out: null,
      actual_check_in_utc: new Date(`${pendingDay1}T10:00:00.000Z`),
      actual_check_out_utc: new Date(`${pendingDay1}T15:00:00.000Z`),
      actual_hours: 5.0,
      attendance_id: 'att-submitted-3',
      reason: 'Pending correction details',
      is_leave_day: true,
      leave_type: 'annual_leave',
    },
    {
      id: 'td-other-client',
      timesheet_id: 'ts-other-client',
      work_date: approvedDay1,
      shift_name: 'Other Client Shift',
      actual_check_in: '07:00',
      actual_check_out: '19:00',
      is_corrected: false,
      corrected_check_in: null,
      corrected_check_out: null,
      actual_check_in_utc: new Date(`${approvedDay1}T07:00:00.000Z`),
      actual_check_out_utc: new Date(`${approvedDay1}T19:00:00.000Z`),
      actual_hours: 12.0,
      attendance_id: 'att-other-client',
      reason: 'Internal',
      is_leave_day: false,
      leave_type: null,
    },
  ],
  attendances: [
    // Active guard currently on duty (check_out_at = null)
    {
      id: 'att-live-1',
      user_id: 'guard-1',
      branch_id: 'branch-1',
      check_in_at: new Date(Date.now() - 2 * 3600000),
      check_out_at: null,
      hours_worked: null,
      shift: {
        branch_id: 'branch-1',
        branch: { timezone: 'Europe/London' },
      },
    },
    // Completed attendance not yet in any timesheet -> Pending approval (6.5 hrs)
    {
      id: 'att-unsynced-pending',
      user_id: 'guard-2',
      branch_id: 'branch-1',
      check_in_at: new Date(`${pendingDay2}T08:00:00.000Z`),
      check_out_at: new Date(`${pendingDay2}T14:30:00.000Z`),
      hours_worked: 6.5,
      shift: {
        branch_id: 'branch-1',
        branch: { timezone: 'Europe/London' },
      },
    },
    // Completed attendance already linked to td-approved-1 -> must NOT double-count as pending
    {
      id: 'att-approved-1',
      user_id: 'guard-1',
      branch_id: 'branch-1',
      check_in_at: new Date(`${approvedDay1}T08:00:00.000Z`),
      check_out_at: new Date(`${approvedDay1}T16:00:00.000Z`),
      hours_worked: 8.0,
      shift: {
        branch_id: 'branch-1',
        branch: { timezone: 'Europe/London' },
      },
    },
  ],
  accessLogs: [] as any[],
};

jest.mock('../../config/prisma', () => {
  return {
    prisma: {
      branch: {
        findUnique: async ({ where }: any) =>
          mockStore.branches.find((b) => b.id === where.id) || null,
        findMany: async ({ where }: any) =>
          mockStore.branches.filter((b) => {
            if (where?.client_id && b.client_id !== where.client_id) return false;
            if (where?.id && b.id !== where.id) return false;
            if (where?.is_active !== undefined && b.is_active !== where.is_active) return false;
            if (where?.deleted_at === null && b.deleted_at !== null) return false;
            return true;
          }),
      },
      attendance: {
        findMany: async ({ where }: any) =>
          mockStore.attendances.filter((a) => {
            const branchIn = where?.shift?.branch_id?.in;
            if (branchIn && !branchIn.includes(a.branch_id)) return false;
            if (where?.check_out_at === null && a.check_out_at !== null) return false;
            if (where?.check_out_at?.not === null && a.check_out_at === null) return false;
            if (where?.check_in_at?.not === null && a.check_in_at === null) return false;
            if (where?.check_in_at?.gte && a.check_in_at < where.check_in_at.gte) return false;
            if (where?.check_in_at?.lte && a.check_in_at > where.check_in_at.lte) return false;
            return true;
          }),
      },
      alert: {
        count: async () => 0,
      },
      patrolScan: {
        count: async () => 0,
        findMany: async () => [],
      },
      $queryRawUnsafe: async (sql: string, ...params: any[]) => {
        const q = sql.replace(/\s+/g, ' ').trim();

        if (q.includes('FROM clients') && q.includes('WHERE id = ?')) {
          return mockStore.clients.filter((c) => c.id === params[0]);
        }

        if (q.includes('FROM timesheet_days td') && q.includes('JOIN timesheets t')) {
          // Extract branch_id IN (?, ...) params first, then optional work_date bounds
          const inMatch = q.match(/t\.branch_id IN \(([^)]+)\)/);
          const branchCount = inMatch ? inMatch[1].split(',').length : 0;
          const branchIds = params.slice(0, branchCount);
          let pIdx = branchCount;
          const startDate = q.includes('td.work_date >= ?') ? params[pIdx++] : undefined;
          const endDate = q.includes('td.work_date <= ?') ? params[pIdx++] : undefined;

          return mockStore.timesheetDays
            .map((td) => {
              const t = mockStore.timesheets.find((ts) => ts.id === td.timesheet_id);
              const u = t ? mockStore.users.find((usr) => usr.id === t.user_id) : null;
              if (!t || !u) return null;
              if (!branchIds.includes(t.branch_id)) return null;
              if (!(Number(td.actual_hours) > 0)) return null;
              if (startDate && td.work_date < startDate) return null;
              if (endDate && td.work_date > endDate) return null;

              return {
                id: td.id,
                work_date: td.work_date,
                shift_name: td.shift_name,
                actual_check_in: td.actual_check_in,
                actual_check_out: td.actual_check_out,
                is_corrected: td.is_corrected,
                corrected_check_in: td.corrected_check_in,
                corrected_check_out: td.corrected_check_out,
                actual_check_in_utc: td.actual_check_in_utc,
                actual_check_out_utc: td.actual_check_out_utc,
                actual_hours: td.actual_hours,
                attendance_id: td.attendance_id,
                branch_id: t.branch_id,
                user_id: t.user_id,
                timesheet_status: t.status,
                guard_name: u.name,
              };
            })
            .filter(Boolean);
        }

        if (q.includes('FROM incidents i')) {
          return [];
        }

        return [];
      },
      $executeRawUnsafe: async (_sql: string, ...params: any[]) => {
        mockStore.accessLogs.push(params);
        return 1;
      },
    },
  };
});

import app from '../../app';

function signClientToken(clientId: string, email: string): string {
  return jsonwebtoken.sign(
    {
      sub: clientId,
      email,
      role: 'client',
      type: 'client_access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '1h' }
  );
}

function assertNoSensitiveData(payload: any): void {
  const serialized = JSON.stringify(payload);
  const forbiddenKeysOrValues = [
    'hourly_rate',
    '19.5',
    '21.0',
    'correction_reason',
    'GPS delay',
    'leave_type',
    'sick_leave',
    'annual_leave',
    'is_leave_day',
    '+447700900',
    'SIA-998877',
    'SIA-112233',
    'ID-445566',
    'ID-778899',
    'Riverton Tower',
    '12.0',
  ];
  for (const token of forbiddenKeysOrValues) {
    expect(serialized).not.toContain(token);
  }
}

describe('Client Portal - Approved Timesheet Hours Integration', () => {
  const client1Token = signClientToken('client-1', 'client1@acme.co.uk');

  beforeEach(() => {
    capturedPdfText.length = 0;
  });

  it('GET /client/dashboard uses only approved/locked timesheet hours, shows separate pending_approval_hours, keeps live on-duty count, and leaks no private data', async () => {
    const res = await request(app)
      .get('/client/dashboard')
      .set('Authorization', `Bearer ${client1Token}`);

    expect(res.status).toBe(200);
    const data = res.body.data;

    // Live guards on duty comes from attendance check_out_at IS NULL
    expect(data.guards_on_duty_count).toBe(1);

    // Approved Week 1: 8.0 (approved) + 7.5 (locked) = 15.5 hrs
    expect(data.hours_delivered_this_month).toBe(15.5);

    // Pending Week 2: 5.0 (submitted timesheet) + 6.5 (unsynced completed attendance) = 11.5 hrs
    expect(data.pending_approval_hours_this_month).toBe(11.5);

    // Branch totals scoped only to client-1's branch-1
    expect(data.branch_totals).toEqual([
      {
        branch_id: 'branch-1',
        branch_name: 'Acme Depot North',
        approved_hours: 15.5,
        pending_approval_hours: 11.5,
      },
    ]);

    // Today's bucket check (when today is in current month, approvedDay1 = todayLondon)
    if (todayLondon.startsWith(monthPrefix)) {
      expect(data.hours_delivered_today).toBe(8.0);
      expect(data.pending_approval_hours_today).toBe(0);
    }

    assertNoSensitiveData(data);
  });

  it('GET /client/attendance returns approved shifts only, separates pending_approval_hours per branch/day, and blocks other client branches with 403', async () => {
    const monthEnd = `${monthPrefix}-${String(new Date(Date.UTC(utcYear, utcMonthIdx + 1, 0)).getUTCDate()).padStart(2, '0')}`;
    const res = await request(app)
      .get(`/client/attendance?start_date=${monthPrefix}-01&end_date=${monthEnd}`)
      .set('Authorization', `Bearer ${client1Token}`);

    expect(res.status).toBe(200);
    const data = res.body.data;

    // Approved hours = 15.5 (Week 1), Pending approval = 11.5 (Week 2)
    expect(data.approved_hours).toBe(15.5);
    expect(data.total_hours).toBe(15.5);
    expect(data.pending_approval_hours).toBe(11.5);
    expect(data.total_records).toBe(2);

    // Only approved/locked shifts are returned in items; each has only allowed fields
    expect(data.items.map((i: any) => i.id).sort()).toEqual(['td-approved-1', 'td-locked-2']);
    for (const item of data.items) {
      expect(Object.keys(item).sort()).toEqual([
        'branch_id',
        'branch_name',
        'check_in_count',
        'check_out_count',
        'clock_in_time',
        'clock_out_time',
        'guard_name',
        'id',
        'shift_name',
        'status',
        'total_hours',
        'work_date',
      ]);
      expect(['approved', 'locked']).toContain(item.status);
    }

    // Per-branch, per-day breakdown clearly separates approved vs pending approval
    const dayMap = new Map(
      data.branch_daily_summary.map((d: any) => [`${d.branch_id}::${d.date}`, d])
    );
    expect(dayMap.get(`branch-1::${approvedDay1}`)).toMatchObject({
      approved_hours: 8,
      pending_approval_hours: 0,
    });
    expect(dayMap.get(`branch-1::${approvedDay2}`)).toMatchObject({
      approved_hours: 7.5,
      pending_approval_hours: 0,
    });
    expect(dayMap.get(`branch-1::${pendingDay1}`)).toMatchObject({
      approved_hours: 0,
      pending_approval_hours: 5,
    });
    expect(dayMap.get(`branch-1::${pendingDay2}`)).toMatchObject({
      approved_hours: 0,
      pending_approval_hours: 6.5,
    });

    assertNoSensitiveData(data);

    // Strict client scope check: querying another client's branch returns 403 FORBIDDEN
    const forbiddenRes = await request(app)
      .get('/client/attendance?branch_id=branch-2')
      .set('Authorization', `Bearer ${client1Token}`);

    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.error.code).toBe('FORBIDDEN');
  });

  it('GET /client/reports/monthly (Excel) exports approved hours only with "Approved hours only" label and omits pending hours', async () => {
    const res = await request(app)
      .get(`/client/reports/monthly?month=${monthPrefix}&format=excel`)
      .set('Authorization', `Bearer ${client1Token}`)
      .responseType('blob');

    // Supertest returns buffer when responseType('blob') or binary
    const buf = Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text || '');
    expect(res.status).toBe(200);

    const wb = XLSX.read(buf, { type: 'buffer' });
    const execSheet = XLSX.utils.sheet_to_json(wb.Sheets['Executive Summary'], { header: 1 }) as any[][];
    const logSheet = XLSX.utils.sheet_to_json(wb.Sheets['Attendance Logs'], { header: 1 }) as any[][];

    const execFlat = execSheet.flat().map(String).join(' | ');
    const logFlat = logSheet.flat().map(String).join(' | ');

    expect(execFlat).toContain('Approved hours only');
    expect(execFlat).toContain('15.5');
    expect(logFlat).toContain('Approved hours only');
    expect(logFlat).toContain('John Approved');
    expect(logFlat).not.toContain('Alice Pending');
    expect(logFlat).not.toContain('Perimeter Patrol');
    expect(logFlat).not.toContain('SIA-998877');
    expect(logFlat).not.toContain('GPS delay');
  });

  it('GET /client/reports/monthly (PDF) renders approved hours only with "Approved hours only" label and omits pending/private data', async () => {
    const res = await request(app)
      .get(`/client/reports/monthly?month=${monthPrefix}&format=pdf`)
      .set('Authorization', `Bearer ${client1Token}`);

    expect(res.status).toBe(200);
    const pdfContent = capturedPdfText.join('\n');

    expect(pdfContent).toContain('Approved hours only');
    expect(pdfContent).toContain('Branch Delivery Breakdown (Approved hours only)');
    expect(pdfContent).toContain('15.5 hrs');
    expect(pdfContent).toContain('Acme Depot North');
    expect(pdfContent).not.toContain('Alice Pending');
    expect(pdfContent).not.toContain('11.5');
    expect(pdfContent).not.toContain('SIA-998877');
    expect(pdfContent).not.toContain('GPS delay');
    expect(pdfContent).not.toContain('19.5');
  });
});
