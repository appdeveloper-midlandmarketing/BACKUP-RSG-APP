import { BackendPlugin } from './types';
import { welfareCheckPlugin } from './welfare-check';
import { sosPlugin } from './sos';
import { incidentsPlugin } from './incidents';
import { clientPortalPlugin } from './client-portal';
import { occurrenceBookPlugin } from './occurrence-book';
import { leavePlugin } from './leave';
import { timesheetsPlugin } from './timesheets';
import { payrollPlugin } from './payroll';
import { permissionsPlugin } from './permissions';
import { helpSupportPlugin } from './help-support';
import { pushNotificationsPlugin } from './push-notifications';

/**
 * ============================================================================
 * RSG BACKEND PLUGIN REGISTRY
 * ============================================================================
 * To turn ON a plugin:  set `enabled: true`
 * To turn OFF a plugin: set `enabled: false`
 * To remove a plugin:   remove its entry from this list and delete its folder.
 * ============================================================================
 */
export const plugins: BackendPlugin[] = [
  welfareCheckPlugin,
  sosPlugin,
  incidentsPlugin,
  clientPortalPlugin,
  occurrenceBookPlugin,
  leavePlugin,
  timesheetsPlugin,
  payrollPlugin,
  permissionsPlugin,
  helpSupportPlugin,
  pushNotificationsPlugin,
];
