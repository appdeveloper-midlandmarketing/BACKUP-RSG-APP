import { registerNotificationSource } from '../registry';
import { alertsNotificationSource } from './alertsSource';
import { leaveNotificationSource } from './leaveSource';
import { clientRequestsNotificationSource } from './clientRequestsSource';

let defaultsRegistered = false;

/**
 * Registers the built-in portal notification sources once.
 * Future plugins can call `registerNotificationSource(...)` independently.
 */
export function ensureDefaultNotificationSources(): void {
  if (defaultsRegistered) return;
  defaultsRegistered = true;
  registerNotificationSource(alertsNotificationSource);
  registerNotificationSource(leaveNotificationSource);
  registerNotificationSource(clientRequestsNotificationSource);
}
