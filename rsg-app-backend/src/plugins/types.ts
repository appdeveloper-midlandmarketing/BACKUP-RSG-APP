import { Router } from 'express';

export interface BackendPluginRoute {
  path: string;
  router: Router;
}

export interface AttendanceLifecycleEvent {
  attendanceId: string;
  userId: string;
  branchId?: string | null;
  shiftId?: string | null;
  checkInAt?: Date | null;
  checkOutAt?: Date | null;
  action: 'check_in' | 'break_start' | 'break_end' | 'check_out' | 'force_checkout' | 'auto_checkout' | 'manual';
  systemGenerated?: boolean;
}

export interface PushNotificationEvent {
  userIds?: string[];
  branchId?: string;
  excludeUserId?: string;
  category: 'welfare' | 'handover' | 'shift' | 'leave' | 'payroll' | 'general';
  title: string;
  body: string;
  data?: Record<string, unknown>;
  channelId?: string;
  priority?: 'default' | 'normal' | 'high';
}

export interface BackendPlugin {
  name: string;
  enabled: boolean;
  routes?: BackendPluginRoute;
  initDb?: () => Promise<void>;
  initJobs?: () => void | Promise<void>;
  onAttendanceChanged?: (event: AttendanceLifecycleEvent) => void | Promise<void>;
  onAttendanceCompleted?: (event: AttendanceLifecycleEvent) => void | Promise<void>;
  onPushEvent?: (event: PushNotificationEvent) => void | Promise<void>;
}
