export interface OccurrenceAttachment {
  id: string;
  entry_id: string;
  version_number: number;
  file_url: string;
  file_name: string;
  original_name: string;
  file_type: string;
  file_size: number;
  created_at: string;
}

export interface OccurrenceVersion {
  id: string;
  entry_id: string;
  version_number: number;
  type: string;
  narrative: string;
  time_of_event: string;
  correction_reason: string;
  author_id: string;
  author_name: string;
  created_at: string;
}

export interface OccurrenceEntry {
  id: string;
  entry_number: string;
  branch_id: string;
  branch_name?: string;
  branchTimeZone?: string | null;
  branch_timezone?: string | null;
  shift_id?: string | null;
  shift_name?: string | null;
  author_id: string;
  author_name?: string;
  type: string;
  narrative: string;
  time_of_event: string;
  version: number;
  is_hidden_from_report: boolean;
  request_id?: string | null;
  created_at: string;
  updated_at: string;
  attachments?: OccurrenceAttachment[];
  versions?: OccurrenceVersion[];
}

export interface OccurrenceEntryType {
  id: string;
  key: string;
  label: string;
  description?: string | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface OccurrenceHandoverTemplate {
  id: string;
  title: string;
  description?: string | null;
  is_required: boolean;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface HandoverChecklistItem {
  id: string;
  title: string;
  completed: boolean;
  notes?: string;
}

export interface HandoverOutstandingAction {
  id: string;
  description: string;
  priority: 'low' | 'medium' | 'high';
  status: 'open' | 'resolved';
  notes?: string;
}

export interface OccurrenceHandover {
  id: string;
  handover_number: string;
  branch_id: string;
  branch_name?: string;
  branchTimeZone?: string | null;
  branch_timezone?: string | null;
  shift_id?: string | null;
  shift_name?: string | null;
  offgoing_guard_id: string;
  offgoing_guard_name?: string;
  incoming_guard_id?: string | null;
  incoming_guard_name?: string | null;
  status: 'pending' | 'acknowledged' | 'overdue';
  notes?: string | null;
  checklist: HandoverChecklistItem[];
  outstanding_actions: HandoverOutstandingAction[];
  ack_deadline_minutes: number;
  ack_deadline_at: string;
  acknowledged_at?: string | null;
  acknowledgment_notes?: string | null;
  request_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OccurrenceFilters {
  branch_id?: string;
  date?: string;
  type?: string;
  author_id?: string;
  search?: string;
  include_hidden?: boolean;
  page?: number;
  limit?: number;
}

export interface HandoverFilters {
  branch_id?: string;
  date?: string;
  status?: string;
  page?: number;
  limit?: number;
}

export interface LocalAttachment {
  uri: string;
  name: string;
  type: string;
  size?: number;
}

export type PendingUploadKind = 'entry' | 'correction' | 'handover';

export interface OccurrencePendingUpload {
  id: string;
  kind: PendingUploadKind;
  target_id?: string; // entry ID if correction
  branch_id: string;
  request_id: string;
  data: any;
  files?: LocalAttachment[];
  time_of_event: string;
  created_at: string;
  attempt_count: number;
  last_error?: string | null;
  last_error_status?: number | null;
  needs_attention?: boolean;
  is_syncing?: boolean;
  upload_progress?: number;
  status?: 'pending' | 'syncing' | 'failed' | 'needs_attention';
}
