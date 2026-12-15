import { BackendPlugin } from '../types';
import { initHelpSupportDb } from './help-support.db';
import { helpSupportRouter } from './help-support.routes';

export const helpSupportPlugin: BackendPlugin = {
  name: 'help-support',
  enabled: true,
  routes: {
    path: '/help-support',
    router: helpSupportRouter,
  },
  initDb: initHelpSupportDb,
};

export default helpSupportPlugin;
export * from './types';
export * from './help-support.service';
export * from './help-support.routes';
