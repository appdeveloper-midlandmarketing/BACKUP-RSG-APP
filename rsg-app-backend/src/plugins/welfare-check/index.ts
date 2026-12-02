import { BackendPlugin } from '../types';
import { initWelfareCheckDb } from './welfare-check.db';
import { initWelfareCheckJobs } from './welfare-check.cron';
import { welfareCheckRouter } from './welfare-check.routes';

export const welfareCheckPlugin: BackendPlugin = {
  name: 'welfare-check',
  enabled: true,
  routes: {
    path: '/welfare-check',
    router: welfareCheckRouter,
  },
  initDb: initWelfareCheckDb,
  initJobs: initWelfareCheckJobs,
};

export * from './types';
export * from './welfare-check.service';
