export type TimeRangeFilter = 'today' | '7d' | '30d';

export interface DashboardFilters {
  clientId: string;
  branchId: string;
  timeRange: TimeRangeFilter;
}

export interface DashboardClientOption {
  id: string;
  name: string;
  code?: string | null;
  contact_photo?: string | null;
  status?: string;
}

export interface DashboardBranchOption {
  id: string;
  name: string;
  address?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  radius_m?: number;
  is_active?: boolean;
  client_id?: string | null;
  client?: {
    id: string;
    name: string;
    code?: string | null;
    status?: string;
  } | null;
}

export interface DashboardAlertItem {
  id: string;
  type: string;
  severity: string;
  status: string;
  message: string;
  branch_id?: string | null;
  created_at: string;
  branch?: {
    id: string;
    name: string;
    address?: string | null;
  } | null;
  sosId?: string;
  guardName?: string | null;
  clientName?: string | null;
}

export function getInitials(name?: string | null, fallback = 'RS'): string {
  if (!name) return fallback;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatTimeAgo(isoDate?: string | null): string {
  if (!isoDate) return 'just now';
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return 'just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatPenceCurrency(pence: number | null | undefined, currency = 'GBP'): string {
  if (pence === null || pence === undefined || Number.isNaN(pence)) return '£0.00';
  const sym = currency === 'GBP' ? '£' : `${currency} `;
  return `${sym}${(pence / 100).toFixed(2)}`;
}

export function getTimeRangeDays(range: TimeRangeFilter): number {
  if (range === 'today') return 1;
  if (range === '30d') return 30;
  return 7;
}

export function getTimeRangeLabel(range: TimeRangeFilter): string {
  if (range === 'today') return 'Today';
  if (range === '30d') return 'Last 30 days';
  return 'Last 7 days';
}

export function formatLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addLocalDays(d: Date, deltaDays: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  copy.setDate(copy.getDate() + deltaDays);
  return copy;
}

export interface TimeRangeBounds {
  range: TimeRangeFilter;
  days: number;
  label: string;
  start: Date;
  end: Date;
  startMs: number;
  endMs: number;
  prevStart: Date;
  prevEnd: Date;
  prevStartMs: number;
  prevEndMs: number;
  startYmd: string;
  endYmd: string;
  /** Padded by ±1 local day for UTC-based backend query params so no local records are clipped */
  apiStartYmd: string;
  apiEndYmd: string;
  prevApiStartYmd: string;
  prevApiEndYmd: string;
  /** Plain local YYYY-MM-DD list covering the current period (length 1, 7, or 30) */
  localDates: string[];
}

export function getTimeRangeBounds(
  range: TimeRangeFilter,
  now: Date = new Date()
): TimeRangeBounds {
  const days = getTimeRangeDays(range);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const start = addLocalDays(todayStart, -(days - 1));
  const end = now;

  const prevStart = addLocalDays(start, -days);
  const prevEnd = new Date(start.getTime() - 1);

  const localDates: string[] = [];
  for (let i = 0; i < days; i++) {
    localDates.push(formatLocalYmd(addLocalDays(start, i)));
  }

  return {
    range,
    days,
    label: getTimeRangeLabel(range),
    start,
    end,
    startMs: start.getTime(),
    endMs: end.getTime(),
    prevStart,
    prevEnd,
    prevStartMs: prevStart.getTime(),
    prevEndMs: prevEnd.getTime(),
    startYmd: formatLocalYmd(start),
    endYmd: formatLocalYmd(todayStart),
    apiStartYmd: formatLocalYmd(addLocalDays(start, -1)),
    apiEndYmd: formatLocalYmd(addLocalDays(todayStart, 1)),
    prevApiStartYmd: formatLocalYmd(addLocalDays(prevStart, -1)),
    prevApiEndYmd: formatLocalYmd(start),
    localDates,
  };
}

export function isWithinTimeRange(
  isoDate: string | null | undefined,
  range: TimeRangeFilter,
  now: Date = new Date()
): boolean {
  if (!isoDate) return false;
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return false;
  const bounds = getTimeRangeBounds(range, now);
  return ts >= bounds.startMs && ts <= bounds.endMs;
}

export function isWithinBounds(
  isoDate: string | null | undefined,
  startMs: number,
  endMs: number
): boolean {
  if (!isoDate) return false;
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return false;
  return ts >= startMs && ts <= endMs;
}

export function latLngToCartesian(
  lat: number,
  lng: number,
  radius: number
): [number, number, number] {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const y = radius * Math.cos(phi);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  return [x, y, z];
}
