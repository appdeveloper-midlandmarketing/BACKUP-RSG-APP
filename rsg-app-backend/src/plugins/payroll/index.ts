import { BackendPlugin } from '../types';
import { initPayrollDb } from './payroll.db';
import { payrollRouter } from './payroll.routes';

export const payrollPlugin: BackendPlugin = {
  name: 'payroll',
  enabled: true,
  routes: {
    path: '/payroll',
    router: payrollRouter,
  },
  initDb: initPayrollDb,
};

export default payrollPlugin;
export * from './types';
export * from './payroll.service';
export * from './payroll.routes';
export * from './payroll.engine';
export * from './payroll.loader';
export * from './payroll.timezone';
