import type { WebPlugin } from './types';
import { welfareCheckPlugin } from './welfare-check';
import { sosPlugin } from './sos';
import { incidentsPlugin } from './incidents';
import { occurrenceBookPlugin } from './occurrence-book';
import { leavePlugin } from './leave';
import { payrollPlugin } from './payroll';
import { permissionsPlugin } from './permissions';
import { helpSupportPlugin } from './help-support';

/**
 * ============================================================================
 * RSG WEB PORTAL PLUGIN REGISTRY
 * ============================================================================
 * To turn ON a plugin:  set `enabled: true`
 * To turn OFF a plugin: set `enabled: false`
 * To remove a plugin:   remove its entry from this list and delete its folder.
 * ============================================================================
 */
export const plugins: WebPlugin[] = [
  welfareCheckPlugin,
  sosPlugin,
  incidentsPlugin,
  occurrenceBookPlugin,
  leavePlugin,
  payrollPlugin,
  permissionsPlugin,
  helpSupportPlugin,
];
