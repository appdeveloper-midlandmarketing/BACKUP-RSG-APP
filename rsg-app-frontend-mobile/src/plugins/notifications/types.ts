export type NotificationCategory = 'welfare' | 'handover' | 'shift' | 'leave';

export type NotificationTargetScreen =
  | 'Home'
  | 'OccurrenceBook'
  | 'Rota'
  | 'MyLeaves';

export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  createdAt: string; // ISO UTC string
  read: boolean;
  targetScreen: NotificationTargetScreen;
  entityId?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface NotificationPreferences {
  welfareEnabled: boolean;
  handoverEnabled: boolean;
  shiftEnabled: boolean;
  leaveEnabled: boolean;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
}

export interface NotificationBaselineState {
  initialized: boolean;
  notifiedWelfareIds: string[];
  knownHandoverIds: string[];
  knownShiftKeys: string[];
  knownLeaveStatuses: Record<string, string>;
  knownCheckoutIds: string[];
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  welfareEnabled: true,
  handoverEnabled: true,
  shiftEnabled: true,
  leaveEnabled: true,
  soundEnabled: true,
  vibrationEnabled: true,
};

export const DEFAULT_BASELINE_STATE: NotificationBaselineState = {
  initialized: false,
  notifiedWelfareIds: [],
  knownHandoverIds: [],
  knownShiftKeys: [],
  knownLeaveStatuses: {},
  knownCheckoutIds: [],
};
