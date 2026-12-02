import { BackendPlugin } from '../types';
import { initIncidentsDb } from './incidents.db';
import { incidentsRouter } from './incidents.routes';

export const incidentsPlugin: BackendPlugin = {
  name: 'incidents',
  enabled: true,
  routes: {
    path: '/incidents',
    router: incidentsRouter,
  },
  initDb: initIncidentsDb,
};

export default incidentsPlugin;
export * from './types';
export * from './incidents.service';
export * from './incidents.routes';
