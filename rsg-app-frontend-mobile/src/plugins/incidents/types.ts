export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentStatus = 'draft' | 'submitted' | 'reviewed' | 'approved' | 'closed';

export interface IncidentCategory {
  id: string;
  name: string;
  description?: string | null;
  default_severity: IncidentSeverity;
  is_active: boolean;
}

export interface LocalAttachment {
  id: string;
  uri: string;
  name: string;
  type: string; // 'image/jpeg', 'image/png', 'video/mp4'
  size: number;
  isRemote?: boolean;
}

export interface MobileIncident {
  id: string;
  incident_number?: string;
  category_id: string;
  category_name?: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  description: string;
  location_name: string;
  lat?: number | null;
  lng?: number | null;
  time_of_event: string;
  actions_taken: string;
  witnesses?: string | null;
  guard_id?: string;
  guard_name?: string;
  branch_id?: string;
  branch_name?: string;
  branchTimeZone?: string | null;
  branch_timezone?: string | null;
  shift_id?: string | null;
  request_id?: string;
  attachments?: LocalAttachment[];
  review_notes?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  approval_notes?: string | null;
  approved_by_name?: string | null;
  approved_at?: string | null;
  closing_notes?: string | null;
  closed_by_name?: string | null;
  closed_at?: string | null;
  created_at: string;
  updated_at?: string;
  isPendingUpload?: boolean;
  uploadError?: string | null;
  retryCount?: number;
  nextRetryAt?: number;
  needsAttention?: boolean;
  needsAttentionReason?: string | null;
  uploadProgress?: number;
  currentPhotoIndex?: number;
  totalPhotos?: number;
  isSyncingNow?: boolean;
}

export interface CreateIncidentMobilePayload {
  title: string;
  category_id: string;
  severity: IncidentSeverity;
  location_name: string;
  lat?: number | null;
  lng?: number | null;
  time_of_event: string;
  description: string;
  actions_taken: string;
  witnesses?: string;
  status: 'draft' | 'submitted';
  branch_id?: string;
  shift_id?: string;
  request_id?: string;
  attachments: LocalAttachment[];
}
