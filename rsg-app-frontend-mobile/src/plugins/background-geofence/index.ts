// Import task definition at module load time so OS background wakeups register the task.
import './task';
import type { MobilePlugin } from '../types';
import { BackgroundGeofenceMonitor } from './BackgroundGeofenceMonitor';
import { backgroundGeofenceService } from './service';

export { backgroundGeofenceService } from './service';
export { BACKGROUND_GEOFENCE_TASK } from './task';

export const backgroundGeofencePlugin: MobilePlugin = {
  name: 'background-geofence',
  enabled: true,
  rootOverlay: BackgroundGeofenceMonitor,
  onAttendanceEvent: () => {
    backgroundGeofenceService.syncWithActiveAttendance().catch(() => {});
  },
};
