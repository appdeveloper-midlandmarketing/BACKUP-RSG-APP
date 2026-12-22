import { BackendPlugin } from '../types';
import { initClientPortalDb } from './client-portal.db';
import { clientPortalRouter } from './client-portal.routes';

export const clientPortalPlugin: BackendPlugin = {
  name: 'client-portal',
  enabled: true,
  routes: {
    path: '/client',
    router: clientPortalRouter,
  },
  initDb: initClientPortalDb,
};

export default clientPortalPlugin;
export * from './types';
export * from './client-portal.service';
export * from './client-portal.reports.service';
export * from './client-portal.routes';
export * from './client-portal.middleware';
