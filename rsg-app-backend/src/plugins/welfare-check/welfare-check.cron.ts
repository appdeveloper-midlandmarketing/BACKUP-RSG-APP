import cron from 'node-cron';
import { welfareCheckService } from './welfare-check.service';

let jobStarted = false;

/**
 * Initializes the background cron job for the Welfare Check plugin.
 * Runs every minute to generate scheduled checks and process timeouts/reminders.
 */
export function initWelfareCheckJobs(): void {
  if (jobStarted) return;

  // Run every minute
  cron.schedule('* * * * *', async () => {
    try {
      const result = await welfareCheckService.runWelfareCheckCycle();
      if (result.checksCreated > 0 || result.missedAlertsCreated > 0) {
        // eslint-disable-next-line no-console
        console.log(
          `🛡️ [WelfareCheckCron] Processed cycle: ${result.checksCreated} checks created, ${result.remindersSent} reminders, ${result.missedAlertsCreated} missed alerts.`
        );
      }
    } catch (err: any) {
      // eslint-disable-next-line no-console
      console.error('❌ [WelfareCheckCron] Error in welfare check cycle:', err?.message || err);
    }
  });

  jobStarted = true;
  // eslint-disable-next-line no-console
  console.log('⏰ [WelfareCheckCron] Welfare check background monitoring job started');
}
