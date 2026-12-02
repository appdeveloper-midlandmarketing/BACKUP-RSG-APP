import { Application } from 'express';
import { plugins } from './plugin.list';
import { BackendPlugin } from './types';

export { plugins } from './plugin.list';
export * from './types';

export const getEnabledPlugins = (): BackendPlugin[] => {
  return plugins.filter((p) => p.enabled);
};

/**
 * Registers routes for all enabled plugins.
 */
export const registerPluginRoutes = (app: Application): void => {
  const activePlugins = getEnabledPlugins();
  for (const plugin of activePlugins) {
    if (plugin.routes) {
      app.use(plugin.routes.path, plugin.routes.router);
      // eslint-disable-next-line no-console
      console.log(`🔌 [Plugin: ${plugin.name}] Route mounted at ${plugin.routes.path}`);
    }
  }
};

/**
 * Executes database setup / migrations for all enabled plugins.
 */
export const initPluginDatabases = async (): Promise<void> => {
  const activePlugins = getEnabledPlugins();
  for (const plugin of activePlugins) {
    if (plugin.initDb) {
      try {
        await plugin.initDb();
        // eslint-disable-next-line no-console
        console.log(`🔌 [Plugin: ${plugin.name}] Database migration complete`);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`❌ [Plugin: ${plugin.name}] Database migration failed:`, err);
        throw err;
      }
    }
  }
};

/**
 * Initializes background cron jobs for all enabled plugins.
 */
export const initPluginJobs = async (): Promise<void> => {
  const activePlugins = getEnabledPlugins();
  for (const plugin of activePlugins) {
    if (plugin.initJobs) {
      try {
        await plugin.initJobs();
        // eslint-disable-next-line no-console
        console.log(`🔌 [Plugin: ${plugin.name}] Background jobs initialized`);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`❌ [Plugin: ${plugin.name}] Background jobs failed to start:`, err);
      }
    }
  }
};
