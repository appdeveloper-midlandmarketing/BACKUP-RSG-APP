import type { ClientBranchItem } from '../../types';
import { latLngToCartesian } from './globeLandData';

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
 * Strictly parses branch lat/lng as numbers and validates lat in -90..90, lng in -180..180.
 */
export function parseStrictBranchCoords(
  branch: Pick<ClientBranchItem, 'lat' | 'lng'>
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
    return {
      valid: false,
      lat,
      lng,
      rawLat: branch.lat,
      rawLng: branch.lng,
      reason: 'Latitude out of range (-90 to 90)',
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

  if (lat === 0 && lng === 0) {
    return {
      valid: false,
      lat,
      lng,
      rawLat: branch.lat,
      rawLng: branch.lng,
      reason: 'Unset (0, 0) coordinates',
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
}

const SAME_SPOT_THRESHOLD_DEG = 0.3;
const SPREAD_RING_DEG = 0.36;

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
      });
    });
  }

  return entries.map((e) => result.get(e.id)!);
}

export function computeGeoCenter(
  coords: Array<{ lat: number; lng: number }>,
  fallback: { lat: number; lng: number } = { lat: 28, lng: -8 }
): { lat: number; lng: number } {
  if (coords.length === 0) return fallback;
  if (coords.length === 1) {
    return { lat: Math.max(-55, Math.min(60, coords[0].lat)), lng: coords[0].lng };
  }
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const c of coords) {
    const [x, y, z] = latLngToCartesian(c.lat, c.lng, 1);
    sx += x;
    sy += y;
    sz += z;
  }
  const len = Math.hypot(sx, sy, sz);
  if (len < 0.08) return coords[0];
  const cx = sx / len;
  const cy = sy / len;
  const cz = sz / len;
  const lat = (Math.asin(Math.max(-1, Math.min(1, cy))) * 180) / Math.PI;
  const theta = Math.atan2(cz, -cx);
  const lng = ((theta * 180) / Math.PI - 180 + 540) % 360 - 180;
  return { lat: Math.max(-55, Math.min(60, lat)), lng };
}

export function formatBranchStatusWords(guardsOnDuty: number, openExceptions: number): string {
  const gText = `${guardsOnDuty} ${guardsOnDuty === 1 ? 'guard' : 'guards'} on duty`;
  const eText = `${openExceptions} open ${openExceptions === 1 ? 'exception' : 'exceptions'}`;
  return `${gText}, ${eText}`;
}

export type FinalPinColorName = 'Red' | 'Green' | 'Black';

export function getFinalPinColorName(openExceptions: number, guardsOnDuty: number): FinalPinColorName {
  if (openExceptions > 0) return 'Red';
  if (guardsOnDuty > 0) return 'Green';
  return 'Black';
}

export function formatRawCoord(raw: unknown, parsed: number | null): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (parsed !== null) return parsed.toFixed(4);
  return String(raw);
}
