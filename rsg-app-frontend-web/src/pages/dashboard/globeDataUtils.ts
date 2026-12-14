import { latLngToCartesian, type DashboardBranchOption } from './dashboardTypes';

export interface ParsedBranchCoords {
  valid: boolean;
  lat: number | null;
  lng: number | null;
  rawLat: unknown;
  rawLng: unknown;
  reason: string | null;
}

function parseSingleCoord(raw: unknown): { present: boolean; value: number | null } {
  if (raw === null || raw === undefined || typeof raw === 'boolean') {
    return { present: false, value: null };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { present: false, value: null };
    const parsed = Number(trimmed);
    return { present: true, value: Number.isFinite(parsed) ? parsed : null };
  }
  if (typeof raw === 'number') {
    return { present: true, value: Number.isFinite(raw) ? raw : null };
  }
  return { present: true, value: null };
}

/**
 * Strictly parses lat/lng (including numeric strings from Prisma Decimal)
 * and validates ranges: lat in [-90, 90], lng in [-180, 180].
 */
export function parseBranchCoordinates(
  branch: Pick<DashboardBranchOption, 'lat' | 'lng'>
): ParsedBranchCoords {
  const latInfo = parseSingleCoord(branch.lat);
  const lngInfo = parseSingleCoord(branch.lng);

  if (!latInfo.present || !lngInfo.present) {
    return {
      valid: false,
      lat: latInfo.value,
      lng: lngInfo.value,
      rawLat: branch.lat,
      rawLng: branch.lng,
      reason: 'Missing lat/lng',
    };
  }

  if (latInfo.value === null || lngInfo.value === null) {
    return {
      valid: false,
      lat: latInfo.value,
      lng: lngInfo.value,
      rawLat: branch.lat,
      rawLng: branch.lng,
      reason: 'Non-numeric lat/lng',
    };
  }

  const lat = latInfo.value;
  const lng = lngInfo.value;

  if (lat < -90 || lat > 90) {
    const looksSwapped = Math.abs(lat) <= 180 && Math.abs(lng) <= 90;
    return {
      valid: false,
      lat,
      lng,
      rawLat: branch.lat,
      rawLng: branch.lng,
      reason: looksSwapped
        ? 'Latitude out of range (-90 to 90; possible swapped lat/lng)'
        : 'Latitude out of range (-90 to 90)',
    };
  }

  if (lng < -180 || lng > 180) {
    return {
      valid: false,
      lat,
      lng,
      rawLat: branch.lat,
      rawLng: branch.lng,
      reason: 'Longitude out of range (-180 to 180)',
    };
  }

  return {
    valid: true,
    lat,
    lng,
    rawLat: branch.lat,
    rawLng: branch.lng,
    reason: null,
  };
}

export interface SpreadCoordEntry<T> {
  item: T;
  lat: number;
  lng: number;
  displayLat: number;
  displayLng: number;
  wasSpread: boolean;
}

const SAME_SPOT_THRESHOLD_DEG = 0.3; // ~33 km same-city threshold
const SPREAD_RING_DEG = 0.36; // Merges (<12px) at world overview, splits cleanly (>24px) when zoomed in

/**
 * Deterministically spreads branches that share the same city or near-identical coordinates
 * onto a small ring so they merge into one numbered pin at world zoom and split cleanly when clicked/zoomed in.
 */
export function spreadOverlappingCoords<T>(
  entries: Array<{ item: T; id: string; lat: number; lng: number }>
): Array<SpreadCoordEntry<T>> {
  const sorted = entries.slice().sort((a, b) => a.id.localeCompare(b.id));
  const visited = new Set<number>();
  const result = new Map<string, SpreadCoordEntry<T>>();

  for (let i = 0; i < sorted.length; i++) {
    if (visited.has(i)) continue;
    const groupIdx: number[] = [i];
    visited.add(i);

    for (let j = i + 1; j < sorted.length; j++) {
      if (visited.has(j)) continue;
      const dLat = sorted[j].lat - sorted[i].lat;
      const dLng = sorted[j].lng - sorted[i].lng;
      if (Math.hypot(dLat, dLng) <= SAME_SPOT_THRESHOLD_DEG) {
        groupIdx.push(j);
        visited.add(j);
      }
    }

    if (groupIdx.length === 1) {
      const e = sorted[i];
      result.set(e.id, {
        item: e.item,
        lat: e.lat,
        lng: e.lng,
        displayLat: e.lat,
        displayLng: e.lng,
        wasSpread: false,
      });
      continue;
    }

    const avgLat = groupIdx.reduce((sum, idx) => sum + sorted[idx].lat, 0) / groupIdx.length;
    const avgLng = groupIdx.reduce((sum, idx) => sum + sorted[idx].lng, 0) / groupIdx.length;
    const cosLat = Math.max(0.2, Math.cos((avgLat * Math.PI) / 180));
    const ringRadius = SPREAD_RING_DEG * Math.min(2.4, 1 + Math.max(0, groupIdx.length - 3) * 0.16);

    groupIdx.forEach((idx, k) => {
      const e = sorted[idx];
      const angle = (2 * Math.PI * k) / groupIdx.length;
      const rawLat = avgLat + ringRadius * Math.cos(angle);
      const rawLng = avgLng + (ringRadius * Math.sin(angle)) / cosLat;
      const clampedLat = Math.max(-89.9, Math.min(89.9, rawLat));
      const wrappedLng = ((rawLng + 540) % 360) - 180;
      result.set(e.id, {
        item: e.item,
        lat: e.lat,
        lng: e.lng,
        displayLat: clampedLat,
        displayLng: wrappedLng,
        wasSpread: true,
      });
    });
  }

  return entries.map((e) => result.get(e.id)!);
}

/**
 * Computes spherical centroid & angular span to frame a set of coordinates cleanly.
 */
export function computeGeoFit(
  coords: Array<{ lat: number; lng: number }>,
  fallback: { lat: number; lng: number } = { lat: 28, lng: -8 }
): { lat: number; lng: number; spanRad: number } {
  if (coords.length === 0) {
    return { lat: fallback.lat, lng: fallback.lng, spanRad: 0.4 };
  }
  if (coords.length === 1) {
    return { lat: coords[0].lat, lng: coords[0].lng, spanRad: 0.15 };
  }

  let sx = 0;
  let sy = 0;
  let sz = 0;
  const vecs: Array<[number, number, number]> = [];
  for (const c of coords) {
    const [x, y, z] = latLngToCartesian(c.lat, c.lng, 1);
    sx += x;
    sy += y;
    sz += z;
    vecs.push([x, y, z]);
  }

  const len = Math.hypot(sx, sy, sz);
  if (len < 0.08) {
    return { lat: coords[0].lat, lng: coords[0].lng, spanRad: Math.PI };
  }

  const cx = sx / len;
  const cy = sy / len;
  const cz = sz / len;

  const lat = (Math.asin(Math.max(-1, Math.min(1, cy))) * 180) / Math.PI;
  const theta = Math.atan2(cz, -cx);
  const lng = (theta * 180) / Math.PI - 180;
  const normLng = ((lng + 540) % 360) - 180;

  let maxAngle = 0.15;
  for (const [vx, vy, vz] of vecs) {
    const dot = Math.max(-1, Math.min(1, vx * cx + vy * cy + vz * cz));
    const ang = Math.acos(dot);
    if (ang > maxAngle) maxAngle = ang;
  }

  return { lat, lng: normLng, spanRad: maxAngle * 2 };
}

/**
 * Computes a sensible overview camera center so active branches face the viewer
 * on load instead of starting on the far side of the globe.
 */
export function computeOverviewCenter(
  coords: Array<{ lat: number; lng: number }>
): { lat: number; lng: number } {
  if (coords.length === 0) return { lat: 28, lng: -8 };
  const fit = computeGeoFit(coords);
  const clampedLat = Math.max(-55, Math.min(60, fit.lat));
  return { lat: clampedLat, lng: fit.lng };
}

/**
 * Formats the required coverage count for the globe card:
 * - "4 of 4 branches on the map"
 * - "3 of 4, 1 has no location"
 */
export function formatMapCoverageCount(mappedCount: number, totalCount: number): string {
  if (totalCount === 0) {
    return '0 of 0 branches on the map';
  }
  const missing = Math.max(0, totalCount - mappedCount);
  if (missing === 0) {
    return `${mappedCount} of ${totalCount} ${totalCount === 1 ? 'branch' : 'branches'} on the map`;
  }
  return `${mappedCount} of ${totalCount}, ${missing} ${missing === 1 ? 'has' : 'have'} no location`;
}

/**
 * Non-exclusive human-readable status summary for tooltips and branch cards:
 * e.g. "1 guard on duty, 45 open alerts"
 */
export function formatBranchStatusWords(guardsOnDuty: number, openAlerts: number): string {
  const gText = `${guardsOnDuty} ${guardsOnDuty === 1 ? 'guard' : 'guards'} on duty`;
  const aText = `${openAlerts} open ${openAlerts === 1 ? 'alert' : 'alerts'}`;
  return `${gText}, ${aText}`;
}

export type FinalPinColorName = 'Red' | 'Green' | 'Black';

export function getFinalPinColorName(openAlerts: number, guardsOnDuty: number): FinalPinColorName {
  if (openAlerts > 0) return 'Red';
  if (guardsOnDuty > 0) return 'Green';
  return 'Black';
}
