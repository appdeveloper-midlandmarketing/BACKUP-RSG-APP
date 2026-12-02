import { BackendPlugin } from '../types';
import { initLeaveDb } from './leave.db';
import { leaveRouter } from './leave.routes';

export const leavePlugin: BackendPlugin = {
  name: 'leave',
  enabled: true,
  routes: {
    path: '/leave',
    router: leaveRouter,
  },
  initDb: initLeaveDb,
};

export default leavePlugin;
export * from './types';
export * from './leave.service';
export * from './leave.routes';
