import { EventEmitter } from 'events';

export type PayrollRealtimeEventType =
  | 'rate_updated'
  | 'attendance_changed'
  | 'daily_pay_generated'
  | 'period_updated'
  | 'settings_updated';

export interface PayrollRealtimeEvent {
  type: PayrollRealtimeEventType;
  user_id?: string | null;
  branch_id?: string | null;
  work_date?: string | null;
  period_id?: string | null;
  timestamp: string;
}

const emitter = new EventEmitter();
emitter.setMaxListeners(200);

const CHANNEL = 'payroll:event';

export function emitPayrollEvent(
  evt: Omit<PayrollRealtimeEvent, 'timestamp'>
): PayrollRealtimeEvent {
  const payload: PayrollRealtimeEvent = {
    ...evt,
    timestamp: new Date().toISOString(),
  };
  emitter.emit(CHANNEL, payload);
  return payload;
}

export function subscribePayrollEvents(
  listener: (event: PayrollRealtimeEvent) => void
): () => void {
  emitter.on(CHANNEL, listener);
  return () => {
    emitter.off(CHANNEL, listener);
  };
}
