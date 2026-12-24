import { PrismaClient } from '@prisma/client';
import { env } from './env';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });

/**
 * Ensures the MySQL session runs in UTC so NOW(), CURDATE(), and DATE() never depend
 * on the host/container local timezone.
 */
export async function ensureUtcDbSession(): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(`SET time_zone = '+00:00'`);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[Prisma] Could not set session time_zone to +00:00:', err);
  }
}

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
