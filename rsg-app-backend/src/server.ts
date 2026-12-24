process.env.TZ = 'UTC';

import app from './app';
import { env } from './config/env';
import { prisma, ensureUtcDbSession } from './config/prisma';
import { initAttendanceCronJobs } from './modules/attendance/attendance.cron';
import { initPatrolCronJobs } from './modules/patrol/patrol.cron';
import { bootstrapAdmin } from './modules/auth/auth.bootstrap';
import { ensureFaceAuthTable } from './modules/auth/face-auth.db';
import { initPluginDatabases, initPluginJobs } from './plugins';
import {
  detectTimeZoneFromCoordinates,
  hasValidCoordinates,
  isValidIanaTimeZone,
} from './utils/timezone';

/**
 * Ensures any legacy branches still carrying the old "Europe/London" default
 * despite having valid GPS coordinates in another region (e.g. India -> Asia/Kolkata)
 * are synced on startup without modifying shift wall-clock times.
 */
async function syncLegacyBranchTimeZones(): Promise<void> {
  try {
    const branches = await prisma.branch.findMany({
      where: { deleted_at: null },
      select: { id: true, name: true, lat: true, lng: true, timezone: true },
    });
    for (const b of branches) {
      const lat = Number(b.lat);
      const lng = Number(b.lng);
      if (!hasValidCoordinates(lat, lng)) continue;
      const detected = detectTimeZoneFromCoordinates(lat, lng);
      if (!detected) continue;
      const cur = (b.timezone || '').trim();
      if (!cur || !isValidIanaTimeZone(cur) || (cur === 'Europe/London' && detected !== 'Europe/London')) {
        await prisma.branch.update({
          where: { id: b.id },
          data: { timezone: detected },
        });
      }
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('⚠️ Branch timezone startup sync skipped:', err);
  }
}

const startServer = async () => {
  await ensureUtcDbSession();
  await syncLegacyBranchTimeZones();
  await bootstrapAdmin();
  await ensureFaceAuthTable();
  await initPluginDatabases();

  const server = app.listen(env.PORT, '0.0.0.0', () => {
    // eslint-disable-next-line no-console
    console.log(`🛡️ RSG Backend listening on port ${env.PORT} [${env.NODE_ENV}]`);

    if (env.NODE_ENV !== 'test') {
      initAttendanceCronJobs();
      initPatrolCronJobs();
      initPluginJobs();
      // eslint-disable-next-line no-console
      console.log('⏰ Attendance & Patrol background cron jobs initialized');
    }
  });

  const gracefulShutdown = async (signal: string) => {
    // eslint-disable-next-line no-console
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      await prisma.$disconnect();
      // eslint-disable-next-line no-console
      console.log('Database connection closed. Process exited.');
      process.exit(0);
    });

    // Force close if graceful shutdown hangs
    setTimeout(() => {
      // eslint-disable-next-line no-console
      console.error('Forced shutdown due to timeout.');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
};

startServer().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err);
  process.exit(1);
});
