import { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { offlineDb } from '../../services/database';

export const isActiveAttendanceRecord = (att: any): boolean =>
  Boolean(att && (att.status === 'checked_in' || att.status === 'in_progress') && !att.check_out_at);

/**
 * Tracks whether the guard is currently checked in to an active shift.
 * Subscribes to local attendance cache updates and syncs with the server on mount.
 */
export function useCheckInStatus() {
  const [isCheckedIn, setIsCheckedIn] = useState<boolean>(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState<boolean>(true);

  useEffect(() => {
    let mounted = true;

    const applyAttendance = (att: any) => {
      if (!mounted) return;
      setIsCheckedIn(isActiveAttendanceRecord(att));
      setIsCheckingStatus(false);
    };

    const unsubscribe = offlineDb.subscribeCache('active_attendance', applyAttendance);

    // Seed from local cache immediately for offline responsiveness, then refresh from API
    offlineDb
      .getCache<any>('active_attendance')
      .then((cached) => {
        if (mounted && cached !== undefined) {
          setIsCheckedIn(isActiveAttendanceRecord(cached));
        }
      })
      .catch(() => {});

    api
      .getCurrentAttendance()
      .then((att) => applyAttendance(att))
      .catch(async () => {
        try {
          const cached = await offlineDb.getCache<any>('active_attendance');
          applyAttendance(cached);
        } catch {
          if (mounted) {
            setIsCheckedIn(false);
            setIsCheckingStatus(false);
          }
        }
      });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  return { isCheckedIn, isCheckingStatus };
}
