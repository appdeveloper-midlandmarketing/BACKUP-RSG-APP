import { BackendPlugin } from '../types';
import { initSosDb } from './sos.db';
import { sosRouter } from './sos.routes';

export const sosPlugin: BackendPlugin = {
  name: 'sos',
  enabled: true,
  routes: {
    path: '/sos',
    router: sosRouter,
  },
  initDb: initSosDb,
};

export default sosPlugin;
export * from './types';
export * from './sos.service';
export * from './sos.routes';
