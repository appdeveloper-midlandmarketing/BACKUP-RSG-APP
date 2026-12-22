import { AppState } from 'react-native';
import { apiClient, apiFetch, isRateLimited } from '../../api/client';
import { notificationStorage } from './storage';
import { pushService } from './pushService';
import type {
  NotificationBaselineState,
  NotificationItem,
  NotificationPreferences,
} from './types';

type NotificationListener = (
  history: NotificationItem[],
  newlyAdded: NotificationItem[]
) => void;

const POLL_INTERVAL_MS = 60_000;

class NotificationMonitorService {
  private timer: ReturnType<typeof setInterval> | null = null;
  private isPolling = false;
  private currentUserId: string | null = null;
  private listeners = new Set<NotificationListener>();

  subscribe(listener: NotificationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(history: NotificationItem[], newlyAdded: NotificationItem[]): void {
    this.listeners.forEach((listener) => {
      try {
        listener(history, newlyAdded);
      } catch {
        // ignore listener errors
      }
    });
  }

  start(userId: string): void {
    if (!userId) return;
    if (this.currentUserId === userId && this.timer) {
      return;
    }

    this.stop();
    this.currentUserId = userId;

    pushService.initialize().catch(() => {});

    // Initial check immediately
    this.checkNow(userId).catch(() => {});

    // Periodic polling while app is active
    this.timer = setInterval(() => {
      if (
        this.currentUserId &&
        (!AppState.currentState || AppState.currentState === 'active') &&
        !isRateLimited()
      ) {
        this.checkNow(this.currentUserId).catch(() => {});
      }
    }, POLL_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.currentUserId = null;
  }

  async checkNow(userId?: string): Promise<NotificationItem[]> {
    const uid = userId || this.currentUserId;
    if (!uid || this.isPolling || isRateLimited()) {
      return uid ? notificationStorage.getHistory(uid) : [];
    }

    this.isPolling = true;
    try {
      const [baseline, prefs] = await Promise.all([
        notificationStorage.getBaseline(uid),
        notificationStorage.getPreferences(uid),
      ]);

      const nextBaseline: NotificationBaselineState = {
        initialized: baseline.initialized,
        notifiedWelfareIds: [...baseline.notifiedWelfareIds],
        knownHandoverIds: [...baseline.knownHandoverIds],
        knownShiftKeys: [...baseline.knownShiftKeys],
        knownLeaveStatuses: { ...baseline.knownLeaveStatuses },
        knownCheckoutIds: [...baseline.knownCheckoutIds],
      };

      const newlyAdded: NotificationItem[] = [];
      const nowIso = new Date().toISOString();

      // Run all 5 documented API checks in parallel; failures in one never block others
      const [welfareRes, handoverRes, rotaRes, leaveRes, attendanceRes] = await Promise.allSettled([
        apiClient.get('/welfare-check/active'),
        apiFetch<{ handovers: any[] }>('/occurrence-book/handovers?status=pending&limit=20'),
        apiFetch<{ rota: any[] }>('/me/rota'),
        apiFetch<any[]>('/leave/my-requests'),
        apiFetch<{ items?: any[] }>(`/attendance?user_id=${encodeURIComponent(uid)}&limit=10`),
      ]);

      // 1. Welfare Alert Notification (always alert if active & pending & not yet notified)
      if (welfareRes.status === 'fulfilled') {
        const activeCheck = welfareRes.value?.data?.data ?? welfareRes.value?.data;
        if (
          activeCheck &&
          activeCheck.id &&
          activeCheck.status === 'pending' &&
          !nextBaseline.notifiedWelfareIds.includes(activeCheck.id)
        ) {
          nextBaseline.notifiedWelfareIds.push(activeCheck.id);
          if (prefs.welfareEnabled) {
            newlyAdded.push({
              id: `welfare_${activeCheck.id}`,
              category: 'welfare',
              title: 'Welfare Safety Check Alert',
              body: `Please confirm your safety for ${activeCheck.shift_name || 'your active shift'}${
                activeCheck.branch_name ? ` at ${activeCheck.branch_name}` : ''
              }.`,
              createdAt: nowIso,
              read: false,
              targetScreen: 'Home',
              entityId: String(activeCheck.id),
            });
          }
        }
      }

      // 2. Handover Notification (when shift staff submits a handover)
      if (handoverRes.status === 'fulfilled') {
        const handovers = Array.isArray(handoverRes.value?.handovers)
          ? handoverRes.value.handovers
          : [];
        const knownSet = new Set(nextBaseline.knownHandoverIds);

        for (const h of handovers) {
          if (!h?.id) continue;
          const id = String(h.id);
          if (!knownSet.has(id)) {
            knownSet.add(id);
            nextBaseline.knownHandoverIds.push(id);

            const isOwnHandover =
              h.offgoing_guard_id && String(h.offgoing_guard_id) === String(uid);

            if (baseline.initialized && !isOwnHandover && prefs.handoverEnabled) {
              const staffName = h.offgoing_guard_name || 'Shift staff';
              const refNum = h.handover_number ? ` ${h.handover_number}` : '';
              const site = h.branch_name ? ` at ${h.branch_name}` : '';
              newlyAdded.push({
                id: `handover_${id}`,
                category: 'handover',
                title: 'Shift Handover Available',
                body: `${staffName} submitted handover${refNum}${site}. Tap to review and acknowledge.`,
                createdAt: nowIso,
                read: false,
                targetScreen: 'OccurrenceBook',
                entityId: id,
              });
            }
          }
        }
      }

      // 3. Shift Assignment Notification
      if (rotaRes.status === 'fulfilled') {
        const rota = Array.isArray(rotaRes.value?.rota) ? rotaRes.value.rota : [];
        const knownSet = new Set(nextBaseline.knownShiftKeys);

        for (const r of rota) {
          const assignmentId = r.assignment_id || r.id;
          const shiftId = r.shift_id || r.shift?.id;
          if (!assignmentId || !shiftId) continue;

          const startStr = r.start_date ? String(r.start_date).slice(0, 10) : '';
          const endStr = r.end_date ? String(r.end_date).slice(0, 10) : '';
          const key = `${assignmentId}:${shiftId}:${startStr}:${endStr}`;

          if (!knownSet.has(key)) {
            knownSet.add(key);
            nextBaseline.knownShiftKeys.push(key);

            if (baseline.initialized && prefs.shiftEnabled) {
              const shiftName = r.shift?.name || 'Shift';
              const timeRange =
                r.shift?.start_time && r.shift?.end_time
                  ? ` (${r.shift.start_time} - ${r.shift.end_time})`
                  : '';
              const branchName = r.shift?.branch?.name
                ? ` at ${r.shift.branch.name}`
                : '';
              const dateInfo = startStr ? ` starting ${startStr}` : '';

              newlyAdded.push({
                id: `shift_${key}`,
                category: 'shift',
                title: 'New Shift Assigned',
                body: `You have been assigned to ${shiftName}${timeRange}${branchName}${dateInfo}.`,
                createdAt: nowIso,
                read: false,
                targetScreen: 'Rota',
                entityId: String(assignmentId),
              });
            }
          }
        }
      }

      // 4. Leave Approved Notification
      if (leaveRes.status === 'fulfilled') {
        const requests = Array.isArray(leaveRes.value) ? leaveRes.value : [];

        for (const req of requests) {
          if (!req?.id) continue;
          const id = String(req.id);
          const status = String(req.status || '');
          const prevStatus = nextBaseline.knownLeaveStatuses[id];

          if (
            baseline.initialized &&
            status === 'approved' &&
            prevStatus !== 'approved' &&
            prefs.leaveEnabled
          ) {
            const leaveLabel =
              req.leave_type_label || req.leave_type_name || 'Leave';
            const dateRange =
              req.start_date && req.end_date
                ? req.start_date === req.end_date
                  ? req.start_date
                  : `${req.start_date} to ${req.end_date}`
                : '';

            newlyAdded.push({
              id: `leave_approved_${id}`,
              category: 'leave',
              title: 'Leave Request Approved',
              body: `Your ${leaveLabel} request${
                dateRange ? ` (${dateRange})` : ''
              } has been approved.`,
              createdAt: nowIso,
              read: false,
              targetScreen: 'MyLeaves',
              entityId: id,
            });
          }

          nextBaseline.knownLeaveStatuses[id] = status;
        }
      }

      // 5. Auto Check-Out & Force Check-Out Notification
      if (attendanceRes.status === 'fulfilled') {
        const records = Array.isArray(attendanceRes.value?.items)
          ? attendanceRes.value.items
          : [];
        const knownSet = new Set(nextBaseline.knownCheckoutIds);

        for (const rec of records) {
          if (!rec?.id || !rec.check_out_at) continue;
          const id = String(rec.id);
          const notesLower = String(rec.notes || '').toLowerCase();
          const isAuto =
            Boolean(rec.system_generated) || notesLower.includes('auto check-out');
          const isForce = notesLower.includes('force checked-out');
          if (!isAuto && !isForce) continue;

          if (!knownSet.has(id)) {
            knownSet.add(id);
            nextBaseline.knownCheckoutIds.push(id);

            if (baseline.initialized && prefs.shiftEnabled) {
              const shiftName = rec.shift?.name ? ` (${rec.shift.name})` : '';
              newlyAdded.push({
                id: `checkout_${isAuto ? 'auto' : 'force'}_${id}`,
                category: 'shift',
                title: isAuto ? 'Shift Auto Checked Out' : 'Shift Force Checked Out',
                body: isAuto
                  ? `Your shift${shiftName} ended and you were automatically checked out. Please submit your shift handover.`
                  : `An administrator checked you out of your shift${shiftName}. Please submit your shift handover.`,
                createdAt: nowIso,
                read: false,
                targetScreen: 'Home',
                entityId: id,
              });
            }
          }
        }
      }

      nextBaseline.initialized = true;
      await notificationStorage.saveBaseline(uid, nextBaseline);

      const updatedHistory = await notificationStorage.prependNotifications(
        uid,
        newlyAdded
      );

      // Deliver local OS notifications as fallback alongside in-app banner & history
      if (newlyAdded.length > 0) {
        for (const item of newlyAdded) {
          await pushService.sendLocalPush(item, prefs);
        }
        this.emit(updatedHistory, newlyAdded);
      }

      return updatedHistory;
    } finally {
      this.isPolling = false;
    }
  }

  /**
   * Sends an immediate local push + in-app notification when a checked-in
   * employee leaves the branch geofence.
   */
  async notifyGeofenceExit(
    userId: string,
    branchName?: string,
    distanceMeters?: number
  ): Promise<void> {
    if (!userId) return;
    const prefs = await notificationStorage.getPreferences(userId);
    const distText =
      typeof distanceMeters === 'number' ? ` (${Math.round(distanceMeters)} m away)` : '';
    const item: NotificationItem = {
      id: `geofence_exit_${Date.now()}`,
      category: 'shift',
      title: 'Outside Branch Location',
      body: `Outside ${branchName || 'site'} geofence${distText}. Select Out for Break or Check Out.`,
      createdAt: new Date().toISOString(),
      read: false,
      targetScreen: 'Home',
    };
    const updatedHistory = await notificationStorage.prependNotifications(userId, [item]);
    await pushService.sendLocalPush(item, prefs);
    this.emit(updatedHistory, [item]);
  }

  /**
   * Sends an immediate local push + in-app notification when a checked-in
   * employee's break time exceeds the allowed limit.
   */
  async notifyBreakExceeded(
    userId: string,
    usedMinutes: number,
    overMinutes: number,
    allowedMinutes: number,
    options?: { skipLocalPush?: boolean }
  ): Promise<void> {
    if (!userId) return;
    const prefs = await notificationStorage.getPreferences(userId);
    const item: NotificationItem = {
      id: `break_exceeded_${Date.now()}`,
      category: 'shift',
      title: 'Break Time Exceeded',
      body: `You have used ${usedMinutes}m of break time (${overMinutes}m over your ${allowedMinutes}m limit).`,
      createdAt: new Date().toISOString(),
      read: false,
      targetScreen: 'Home',
    };
    const updatedHistory = await notificationStorage.prependNotifications(userId, [item]);
    if (!options?.skipLocalPush) {
      await pushService.sendLocalPush(item, prefs);
    }
    this.emit(updatedHistory, [item]);
  }

  /**
   * Schedules a background OS notification to fire if break exceeds its limit while app is backgrounded.
   */
  async scheduleBreakExceededReminder(
    userId: string,
    delaySeconds: number,
    allowedMinutes: number
  ): Promise<string | null> {
    if (!userId || delaySeconds <= 0) return null;
    const prefs = await notificationStorage.getPreferences(userId);
    return pushService.scheduleBreakExceededNotification(
      delaySeconds,
      allowedMinutes,
      prefs
    );
  }

  /**
   * Cancels a scheduled background break overtime notification.
   */
  async cancelBreakExceededReminder(identifier: string): Promise<void> {
    await pushService.cancelScheduledNotification(identifier);
  }

  /**
   * Sends a local test notification to verify permissions & banner rendering.
   */
  async sendTestNotification(userId: string): Promise<NotificationItem[]> {
    const prefs = await notificationStorage.getPreferences(userId);
    const testItem: NotificationItem = {
      id: `test_${Date.now()}`,
      category: 'welfare',
      title: 'Test Alert Notification',
      body: 'RSG Guard notifications are active for welfare alerts, handovers, shifts, and leave approvals.',
      createdAt: new Date().toISOString(),
      read: false,
      targetScreen: 'Home',
    };
    const updatedHistory = await notificationStorage.prependNotifications(userId, [
      testItem,
    ]);
    await pushService.sendLocalPush(testItem, prefs);
    this.emit(updatedHistory, [testItem]);
    return updatedHistory;
  }
}

export const notificationMonitor = new NotificationMonitorService();
