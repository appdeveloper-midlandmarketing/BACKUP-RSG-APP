import type { MobilePlugin } from './types';
import { welfareCheckPlugin } from './welfare-check';
import { sosPlugin } from './sos';
import { sosPowerShortcutPlugin } from './sos-power-shortcut';
import { incidentsPlugin } from './incidents';
import { occurrenceBookPlugin } from './occurrence-book';
import { leavePlugin } from './leave';
import { payrollPlugin } from './payroll';
import { notificationsPlugin } from './notifications';
import { permissionsPlugin } from './permissions';
import { backgroundGeofencePlugin } from './background-geofence';
import { gpsSecurityPlugin } from './gps-security';
import { helpSupportPlugin } from './help-support';
import { appTutorialPlugin } from './app-tutorial';

/**
 * ============================================================================
 * RSG MOBILE APP PLUGIN REGISTRY
 * ============================================================================
 * To turn ON a plugin:  set `enabled: true`
 * To turn OFF a plugin: set `enabled: false`
 * To remove a plugin:   remove its entry from this list and delete its folder.
 * ============================================================================
 */
export const plugins: MobilePlugin[] = [
  sosPlugin,
  sosPowerShortcutPlugin,
  welfareCheckPlugin,
  incidentsPlugin,
  occurrenceBookPlugin,
  leavePlugin,
  payrollPlugin,
  notificationsPlugin,
  permissionsPlugin,
  backgroundGeofencePlugin,
  gpsSecurityPlugin,
  helpSupportPlugin,
  appTutorialPlugin,
];
