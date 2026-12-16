import { Application } from 'express';
import { plugins } from './plugin.list';
import {
  AttendanceLifecycleEvent,
  BackendPlugin,
  PushNotificationEvent,
} from './types';

export { plugins } from './plugin.list';
export * from './types';

export const getEnabledPlugins = (): BackendPlugin[] => {
  return plugins.filter((p) => p.enabled);
};

/**
 * Dispatches attendance state changes (check-in, breaks, manual entries) to enabled plugins.
 * Plugin errors are isolated so core attendance flows are never blocked.
 */
export const notifyAttendanceChanged = async (
  event: AttendanceLifecycleEvent
): Promise<void> => {
  const activePlugins = getEnabledPlugins();
  for (const plugin of activePlugins) {
    if (plugin.onAttendanceChanged) {
      try {
        await plugin.onAttendanceChanged(event);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`❌ [Plugin: ${plugin.name}] onAttendanceChanged error:`, err);
      }
    }
  }
};

/**
 * Dispatches completed shift events (check-out, force check-out, auto check-out) to enabled plugins.
 * Plugin errors are isolated so checkout never fails if a plugin encounters an issue.
 */
export const notifyAttendanceCompleted = async (
  event: AttendanceLifecycleEvent
): Promise<void> => {
  const activePlugins = getEnabledPlugins();
  for (const plugin of activePlugins) {
    if (plugin.onAttendanceCompleted) {
      try {
        await plugin.onAttendanceCompleted(event);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`❌ [Plugin: ${plugin.name}] onAttendanceCompleted error:`, err);
      }
    }
  }
};

/**
 * Dispatches remote push notification events to enabled plugins (e.g. push-notifications).
 * Plugin errors are isolated so core operations are never blocked.
 */
export const notifyPushEvent = async (
  event: PushNotificationEvent
): Promise<void> => {
  const activePlugins = getEnabledPlugins();
  for (const plugin of activePlugins) {
    if (plugin.onPushEvent) {
      try {
        await plugin.onPushEvent(event);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(`❌ [Plugin: ${plugin.name}] onPushEvent error:`, err);
      }
    }
  }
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
