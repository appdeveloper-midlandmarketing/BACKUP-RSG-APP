import cron from 'node-cron';
import { occurrenceBookService } from './occurrence-book.service';

let cronTask: any = null;

export const initOccurrenceBookJobs = (): void => {
  if (cronTask) {
    cronTask.stop();
  }

  // Run every 2 minutes to evaluate pending shift handovers past their acknowledgment deadline
  cronTask = cron.schedule('*/2 * * * *', async () => {
    try {
      const alertsCreated = await occurrenceBookService.checkOverdueHandovers();
      if (alertsCreated > 0) {
        // eslint-disable-next-line no-console
        console.log(`🚨 [OccurrenceBook] Created ${alertsCreated} alerts for unacknowledged shift handovers`);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('❌ [OccurrenceBook] Error running handover deadline cron check:', err);
    }
  });

  // eslint-disable-next-line no-console
  console.log('⏰ [OccurrenceBook] Shift handover unacknowledged deadline monitor scheduled (every 2m)');
};

export const stopOccurrenceBookJobs = (): void => {
  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }
};
