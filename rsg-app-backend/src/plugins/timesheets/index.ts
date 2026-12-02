import { BackendPlugin } from '../types';
import { initTimesheetsDb } from './timesheets.db';
import { timesheetsRouter } from './timesheets.routes';

export const timesheetsPlugin: BackendPlugin = {
  name: 'timesheets',
  enabled: true,
  routes: {
    path: '/timesheets',
    router: timesheetsRouter,
  },
  initDb: initTimesheetsDb,
};

export default timesheetsPlugin;
export * from './types';
export * from './timesheets.service';
export * from './timesheets.routes';
export * from './timesheets.timezone';
export * from './timesheets.export';
