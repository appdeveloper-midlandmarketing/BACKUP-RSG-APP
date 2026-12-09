import { BackendPlugin } from '../types';
import { initPayrollDb } from './payroll.db';
import { initPayrollJobs } from './payroll.cron';
import { payrollRouter } from './payroll.routes';

export const payrollPlugin: BackendPlugin = {
  name: 'payroll',
  enabled: true,
  routes: {
    path: '/payroll',
    router: payrollRouter,
  },
  initDb: initPayrollDb,
  initJobs: initPayrollJobs,
};

export default payrollPlugin;
export * from './types';
export * from './payroll.service';
export * from './payroll.phase-c.service';
export * from './payroll.phase-d.service';
export * from './payroll.periods';
export * from './payroll.cron';
export * from './payroll.upload';
export * from './payroll.routes';
export * from './payroll.engine';
export * from './payroll.loader';
export * from './payroll.timezone';
