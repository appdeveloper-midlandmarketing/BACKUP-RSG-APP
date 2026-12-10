import crypto from 'crypto';
import path from 'path';
import readline from 'readline';
import dotenv from 'dotenv';
import { PrismaClient, Role } from '@prisma/client';
import { initPayrollDb } from '../plugins/payroll/payroll.db';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const IMPORT_REASON = 'Imported from old employee form';

export interface OldPayRateCandidate {
  user_id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  old_hourly_rate_gbp: number;
  hourly_rate_pence: number;
  effective_from: string;
  reason: string;
  request_id: string;
}

export interface OldPayRatePreview {
  totalEmployeesChecked: number;
  alreadyHasRateCardCount: number;
  noOldPayRateCount: number;
  candidates: OldPayRateCandidate[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function resolveEffectiveFromDate(
  joiningDate: string | null | undefined,
  overrideDate?: string
): string {
  if (overrideDate && DATE_RE.test(overrideDate)) {
    return overrideDate;
  }
  if (joiningDate && DATE_RE.test(joiningDate.trim())) {
    return joiningDate.trim();
  }
  return getTodayUtcDate();
}

export async function buildOldPayRatesPreview(
  prisma: PrismaClient,
  effectiveFromOverride?: string
): Promise<OldPayRatePreview> {
  const employees = await prisma.user.findMany({
    where: {
      role: { not: Role.admin },
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      hourly_rate: true,
      joining_date: true,
    },
    orderBy: { name: 'asc' },
  });

  // Check if payroll_employee_rates table exists yet (read-only check)
  const existingRateUserIds = new Set<string>();
  const tables: any[] = await prisma.$queryRawUnsafe(
    `SHOW TABLES LIKE 'payroll_employee_rates'`
  );
  if (tables.length > 0) {
    const rateRows: Array<{ user_id: string }> = await prisma.$queryRawUnsafe(
      `SELECT DISTINCT user_id FROM payroll_employee_rates`
    );
    for (const row of rateRows) {
      if (row.user_id) existingRateUserIds.add(String(row.user_id));
    }
  }

  let alreadyHasRateCardCount = 0;
  let noOldPayRateCount = 0;
  const candidates: OldPayRateCandidate[] = [];

  for (const emp of employees) {
    if (existingRateUserIds.has(emp.id)) {
      alreadyHasRateCardCount++;
      continue;
    }

    const rawRate = emp.hourly_rate !== null && emp.hourly_rate !== undefined
      ? Number(emp.hourly_rate)
      : NaN;
    if (!Number.isFinite(rawRate) || rawRate <= 0) {
      noOldPayRateCount++;
      continue;
    }

    const hourlyRatePence = Math.round(rawRate * 100);
    if (hourlyRatePence < 1) {
      noOldPayRateCount++;
      continue;
    }

    candidates.push({
      user_id: emp.id,
      name: emp.name,
      email: emp.email,
      role: emp.role,
      status: emp.status,
      old_hourly_rate_gbp: Number(rawRate.toFixed(2)),
      hourly_rate_pence: hourlyRatePence,
      effective_from: resolveEffectiveFromDate(emp.joining_date, effectiveFromOverride),
      reason: IMPORT_REASON,
      request_id: `import-old-pay-rate-${emp.id}`,
    });
  }

  return {
    totalEmployeesChecked: employees.length,
    alreadyHasRateCardCount,
    noOldPayRateCount,
    candidates,
  };
}

export async function applyOldPayRatesImport(
  prisma: PrismaClient,
  candidates: OldPayRateCandidate[]
): Promise<{ importedCount: number; skippedCount: number }> {
  await initPayrollDb();

  let importedCount = 0;
  let skippedCount = 0;

  for (const c of candidates) {
    // Idempotency & double-check that user still has no rate card
    const existing: any[] = await prisma.$queryRawUnsafe(
      `SELECT id FROM payroll_employee_rates WHERE user_id = ? OR request_id = ? LIMIT 1`,
      c.user_id,
      c.request_id
    );
    if (existing.length > 0) {
      skippedCount++;
      continue;
    }

    const newId = crypto.randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO payroll_employee_rates (
        id, user_id, hourly_rate_pence, overtime_type, overtime_rate_pence, overtime_multiplier,
        effective_from, effective_to, reason, created_by, request_id
      ) VALUES (?, ?, ?, NULL, NULL, NULL, ?, NULL, ?, NULL, ?)`,
      newId,
      c.user_id,
      c.hourly_rate_pence,
      c.effective_from,
      c.reason,
      c.request_id
    );

    await prisma.auditLog.create({
      data: {
        user_id: null,
        action: 'PAYROLL_EMPLOYEE_RATE_CREATED',
        entity: 'payroll_employee_rates',
        entity_id: newId,
        details: {
          target_user_id: c.user_id,
          target_user_name: c.name,
          hourly_rate_pence: c.hourly_rate_pence,
          effective_from: c.effective_from,
          reason: c.reason,
          request_id: c.request_id,
          source: 'import-old-pay-rates-script',
        },
      },
    });

    importedCount++;
  }

  return { importedCount, skippedCount };
}

function parseArgs(argv: string[]): { dryRun: boolean; effectiveFrom?: string } {
  let dryRun = false;
  let effectiveFrom: string | undefined;

  for (const arg of argv) {
    if (arg === '--dry-run' || arg === '--preview') {
      dryRun = true;
    } else if (arg.startsWith('--effective-from=')) {
      const val = arg.slice('--effective-from='.length).trim();
      if (!DATE_RE.test(val)) {
        throw new Error(`Invalid --effective-from date '${val}'. Expected YYYY-MM-DD.`);
      }
      effectiveFrom = val;
    }
  }

  return { dryRun, effectiveFrom };
}

async function main() {
  const prisma = new PrismaClient();
  try {
    const { dryRun, effectiveFrom } = parseArgs(process.argv.slice(2));

    console.log('\n====================================================================');
    console.log('   REGION SECURITY GUARDING - IMPORT OLD PAY RATES TO RATE CARDS');
    console.log('====================================================================');
    console.log(`Reason: "${IMPORT_REASON}"`);
    console.log('Policy: Only employees with NO existing Payroll rate card will be imported.');
    console.log('        Existing database values in users.hourly_rate will NOT be modified.\n');

    const preview = await buildOldPayRatesPreview(prisma, effectiveFrom);

    console.log(`Employees checked (non-admin) : ${preview.totalEmployeesChecked}`);
    console.log(`Already have a rate card      : ${preview.alreadyHasRateCardCount} (skipped)`);
    console.log(`No old hourly_rate on record  : ${preview.noOldPayRateCount} (skipped)`);
    console.log(`Ready to import               : ${preview.candidates.length}\n`);

    if (preview.candidates.length === 0) {
      console.log('Nothing to import. No changes were made.\n');
      return;
    }

    console.log('PREVIEW OF RATE CARDS TO CREATE:');
    console.log('--------------------------------------------------------------------');
    for (const c of preview.candidates) {
      console.log(
        `  - ${c.name} <${c.email}> [${c.status}] => £${c.old_hourly_rate_gbp.toFixed(2)}/hr (${c.hourly_rate_pence}p) | effective_from: ${c.effective_from}`
      );
    }
    console.log('--------------------------------------------------------------------\n');

    if (dryRun) {
      console.log('Preview-only mode (--dry-run). No changes were written.\n');
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    const answer = await new Promise<string>((resolve) => {
      rl.question(
        `Apply these ${preview.candidates.length} rate card(s) to Payroll? Type YES to confirm: `,
        (input) => {
          rl.close();
          resolve(input.trim());
        }
      );
    });

    if (answer !== 'YES') {
      console.log('\nOperation cancelled. No rate cards were created.\n');
      return;
    }

    const result = await applyOldPayRatesImport(prisma, preview.candidates);
    console.log(
      `\nImport complete: ${result.importedCount} rate card(s) created, ${result.skippedCount} skipped.\n`
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('\nFailed to import old pay rates:', err?.message || err);
    process.exit(1);
  });
}
