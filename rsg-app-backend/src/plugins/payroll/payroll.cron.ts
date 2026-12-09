import cron from 'node-cron';
import { payrollService } from './payroll.service';
import { payrollPhaseCService } from './payroll.phase-c.service';
import { addDaysPlainDate, getLocalPartsInTimezone } from './payroll.timezone';

let jobStarted = false;
let isRunning = false;
let lastRunLocalDate: string | null = null;

/**
 * Checks if the current local time in settings.timezone matches settings.daily_pay_generation_time
 * (default 06:00 Europe/London) and triggers the nightly daily-pay job once per local day.
 */
export async function tickPayrollDailyPayCron(nowOverride?: Date): Promise<{
  triggered: boolean;
  target_date?: string;
}> {
  if (isRunning) return { triggered: false };
  isRunning = true;

  try {
    const settings = await payrollService.getSettings();
    const now = nowOverride || new Date();
    const local = getLocalPartsInTimezone(now, settings.timezone);
    const targetTime = settings.daily_pay_generation_time || '06:00';

    if (local.time !== targetTime || lastRunLocalDate === local.date) {
      return { triggered: false };
    }

    lastRunLocalDate = local.date;
    const yesterday = addDaysPlainDate(local.date, -1);
    const result = await payrollPhaseCService.runNightlyDailyPayJob(yesterday);

    // eslint-disable-next-line no-console
    console.log(
      `💷 [PayrollCron] Nightly daily pay generated for ${result.regenerated_dates.join(', ')} (${result.total_records} records).`
    );

    return { triggered: true, target_date: result.target_date };
  } finally {
    isRunning = false;
  }
}

export function initPayrollJobs(): void {
  if (jobStarted) return;

  cron.schedule('* * * * *', async () => {
    try {
      await tickPayrollDailyPayCron();
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.error('❌ [PayrollCron] Error in nightly daily pay job:', err?.message || err);
    }
  });

  jobStarted = true;
  // eslint-disable-next-line no-console
  console.log('⏰ [PayrollCron] Nightly daily pay background job started');
}

export function resetPayrollCronForTest(): void {
  lastRunLocalDate = null;
  isRunning = false;
}
