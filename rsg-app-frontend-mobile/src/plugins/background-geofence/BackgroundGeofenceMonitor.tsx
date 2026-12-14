import React, { useEffect } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { useAuth } from '../../context/AuthContext';
import { backgroundGeofenceService } from './service';

/**
 * Root overlay mounted once when authenticated.
 * Keeps background geofence tracking synchronized with the employee's active shift.
 */
export const BackgroundGeofenceMonitor: React.FC = () => {
  const { user } = useAuth();

  useEffect(() => {
    if (!user?.id) {
      backgroundGeofenceService.stopTracking().catch(() => {});
      return;
    }

    backgroundGeofenceService.syncWithActiveAttendance().catch(() => {});

    const subscription = AppState.addEventListener(
      'change',
      (nextState: AppStateStatus) => {
        if (nextState === 'active') {
          backgroundGeofenceService.syncWithActiveAttendance().catch(() => {});
        }
      }
    );

    return () => {
      subscription.remove();
    };
  }, [user?.id]);

  return null;
};
