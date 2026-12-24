export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: 'admin' | 'manager' | 'employee';
  status: 'active' | 'suspended';
  branch_id?: string | null;
  branch_name?: string | null;
  managerial_access?: boolean;
  hourly_rate?: number;
  monthly_hours?: number;
  break_minutes?: number | null;
  id_number?: string | null;
  photo_url?: string | null;
  position?: string | null;
  address?: string | null;
  date_of_birth?: string | null;
  licence_number?: string | null;
  licence_expiry_date?: string | null;
  brp_expiry_date?: string | null;
  restrict_early_start?: boolean;
  auto_checkout?: boolean;
  branch?: {
    id: string;
    name: string;
    address: string;
    lat: number;
    lng: number;
    radius_m: number;
    is_active?: boolean;
    timezone?: string | null;
    timeZone?: string | null;
    timeZoneLabel?: string | null;
  } | null;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface LoginCredentials {
  email: string;
  password: string;
  client_type?: 'mobile' | 'web';
}
