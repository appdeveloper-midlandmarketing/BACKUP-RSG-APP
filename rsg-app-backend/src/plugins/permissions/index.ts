import { BackendPlugin } from '../types';
import { initPermissionsDb } from './permissions.db';
import { permissionsRouter } from './permissions.routes';

export const permissionsPlugin: BackendPlugin = {
  name: 'permissions',
  enabled: true,
  routes: {
    path: '/permissions',
    router: permissionsRouter,
  },
  initDb: initPermissionsDb,
};

export default permissionsPlugin;
export * from './types';
export * from './permissions.service';
export * from './permissions.routes';
