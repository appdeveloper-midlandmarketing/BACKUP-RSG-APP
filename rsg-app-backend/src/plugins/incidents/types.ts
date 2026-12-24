export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentStatus = 'draft' | 'submitted' | 'reviewed' | 'approved' | 'closed';

export interface IncidentCategory {
  id: string;
  name: string;
  description: string | null;
  default_severity: IncidentSeverity;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export interface IncidentAttachment {
  id: string;
  incident_id: string;
  file_url: string;
  file_name: string;
  original_name: string;
  file_type: string;
  file_size: number;
  created_at: Date;
}

export interface IncidentHistoryItem {
  id: string;
  incident_id: string;
  action: string;
  performed_by: string;
  performed_by_name?: string;
  role: string;
  note: string | null;
  diff?: any;
  created_at: Date;
}

export interface Incident {
  id: string;
  incident_number: string;
  category_id: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  description: string;
  location_name: string;
  lat: number | null;
  lng: number | null;
  time_of_event: Date;
  actions_taken: string;
  witnesses: string | null;
  guard_id: string;
  shift_id: string | null;
  branch_id: string;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  review_notes: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  approval_notes: string | null;
  closed_by: string | null;
  closed_at: Date | null;
  closing_notes: string | null;
  request_id: string | null;
  created_at: Date;
  updated_at: Date;

  // Joined fields
  category_name?: string;
  guard_name?: string;
  guard_email?: string;
  guard_phone?: string;
  shift_name?: string;
  branch_name?: string;
  branch_address?: string;
  branchTimeZone?: string | null;
  reviewed_by_name?: string;
  approved_by_name?: string;
  closed_by_name?: string;
  attachments?: IncidentAttachment[];
  history?: IncidentHistoryItem[];
}

export interface IncidentStats {
  total: number;
  draft: number;
  submitted: number;
  reviewed: number;
  approved: number;
  closed: number;
}
