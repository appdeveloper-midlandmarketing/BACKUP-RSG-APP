import { BackendPlugin } from '../types';
import { initOccurrenceBookDb } from './occurrence-book.db';
import { occurrenceBookRouter } from './occurrence-book.routes';
import { initOccurrenceBookJobs } from './occurrence-book.cron';

export const occurrenceBookPlugin: BackendPlugin = {
  name: 'occurrence-book',
  enabled: true,
  routes: {
    path: '/occurrence-book',
    router: occurrenceBookRouter,
  },
  initDb: initOccurrenceBookDb,
  initJobs: initOccurrenceBookJobs,
};

export default occurrenceBookPlugin;
export * from './types';
export * from './occurrence-book.service';
export * from './occurrence-book.routes';
