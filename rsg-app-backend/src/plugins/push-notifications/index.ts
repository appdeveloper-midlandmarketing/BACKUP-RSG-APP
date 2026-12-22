import { BackendPlugin } from '../types';
import { initPushNotificationsDb } from './push-notifications.db';
import pushNotificationsRouter from './push-notifications.routes';
import { pushNotificationsService } from './push-notifications.service';

export const pushNotificationsPlugin: BackendPlugin = {
  name: 'push-notifications',
  enabled: true,
  routes: {
    path: '/push-notifications',
    router: pushNotificationsRouter,
  },
  initDb: initPushNotificationsDb,
  onAttendanceCompleted: (event) => pushNotificationsService.handleAttendanceCompleted(event),
  onPushEvent: (event) => pushNotificationsService.handlePushEvent(event),
};
