import React, { useMemo } from 'react';
import { GLOBE_LAND_DOTS } from './globeLandDots';
import {
  computeGeoCenter,
  formatBranchStatusWords,
  parseStrictBranchCoords,
  spreadOverlappingCoords,
} from './globeDataUtils';
import type { GlobePinItem, GlobeScreenPos } from './GlobeCanvas3D';

export interface StaticEarthFallbackProps {
  pins?: GlobePinItem[];
  selectedBranchId?: string | null;
  interactive?: boolean;
  onHoverPin?: (pin: GlobePinItem | null, pos?: GlobeScreenPos) => void;
  onSelectPin?: (pin: GlobePinItem, pos?: GlobeScreenPos) => void;
}

const CX = 210;
const CY = 195;
const R = 166;
const DEG2RAD = Math.PI / 180;

function projectOrtho(
  lat: number,
  lng: number,
  centerLat: number,
  centerLng: number
): { x: number; y: number; cosC: number } {
  const phi = lat * DEG2RAD;
  const phi0 = centerLat * DEG2RAD;
  const dLam = (lng - centerLng) * DEG2RAD;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const sinPhi0 = Math.sin(phi0);
  const cosPhi0 = Math.cos(phi0);
  const cosDLam = Math.cos(dLam);
  const sinDLam = Math.sin(dLam);
  const cosC = sinPhi0 * sinPhi + cosPhi0 * cosPhi * cosDLam;
  const x = CX + R * cosPhi * sinDLam;
  const y = CY - R * (cosPhi0 * sinPhi - sinPhi0 * cosPhi * cosDLam);
  return { x, y, cosC };
}

function buildGraticulePath(
  points: Array<{ lat: number; lng: number }>,
  centerLat: number,
  centerLng: number
): string {
  let d = '';
  let penDown = false;
  for (const pt of points) {
    const p = projectOrtho(pt.lat, pt.lng, centerLat, centerLng);
    if (p.cosC >= 0.02) {
      d += `${penDown ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)} `;
      penDown = true;
    } else {
      penDown = false;
    }
  }
  return d.trim();
}

/**
 * Static inline SVG Earth shown while the lazy 3D globe chunk loads,
 * and used as the full interactive no-WebGL fallback with the same pins & colors.
 */
export const StaticEarthFallback: React.FC<StaticEarthFallbackProps> = React.memo(
  ({ pins = [], selectedBranchId = null, interactive = false, onHoverPin, onSelectPin }) => {
    const center = useMemo(() => {
      const coords: Array<{ lat: number; lng: number }> = [];
      for (const pin of pins) {
        const parsed = parseStrictBranchCoords(pin.branch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          coords.push({ lat: parsed.lat, lng: parsed.lng });
        }
      }
      return computeGeoCenter(coords, { lat: 30, lng: 10 });
    }, [pins]);

    const graticulePaths = useMemo(() => {
      const paths: string[] = [];
      for (const lat of [-60, -30, 0, 30, 60]) {
        const pts: Array<{ lat: number; lng: number }> = [];
        for (let lng = -180; lng <= 180; lng += 6) pts.push({ lat, lng });
        const d = buildGraticulePath(pts, center.lat, center.lng);
        if (d) paths.push(d);
      }
      for (let lng = -150; lng <= 180; lng += 30) {
        const pts: Array<{ lat: number; lng: number }> = [];
        for (let lat = -84; lat <= 84; lat += 6) pts.push({ lat, lng });
        const d = buildGraticulePath(pts, center.lat, center.lng);
        if (d) paths.push(d);
      }
      return paths;
    }, [center.lat, center.lng]);

    const visibleDots = useMemo(() => {
      const out: Array<{ x: number; y: number; opacity: number }> = [];
      for (const [lat, lng] of GLOBE_LAND_DOTS) {
        const p = projectOrtho(lat, lng, center.lat, center.lng);
        if (p.cosC > 0.05) {
          out.push({
            x: Number(p.x.toFixed(1)),
            y: Number(p.y.toFixed(1)),
            opacity: Number((0.28 + Math.min(1, p.cosC) * 0.56).toFixed(2)),
          });
        }
      }
      return out;
    }, [center.lat, center.lng]);

    const positionedPins = useMemo(() => {
      if (!interactive) return [];
      const valid: Array<{ item: GlobePinItem; id: string; lat: number; lng: number }> = [];
      for (const pin of pins) {
        const parsed = parseStrictBranchCoords(pin.branch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          valid.push({ item: pin, id: pin.branch.id, lat: parsed.lat, lng: parsed.lng });
        }
      }
      return spreadOverlappingCoords(valid).map((entry) => {
        const p = projectOrtho(entry.displayLat, entry.displayLng, center.lat, center.lng);
        let x = p.x;
        let y = p.y;
        if (p.cosC < 0) {
          const dx = x - CX;
          const dy = y - CY;
          const dist = Math.hypot(dx, dy) || 1;
          x = CX + (dx / dist) * (R - 6);
          y = CY + (dy / dist) * (R - 6);
        }
        return { pin: entry.item, x, y };
      });
    }, [interactive, pins, center.lat, center.lng]);

    return (
      <svg
        className="cp-globe-svg"
        viewBox="0 0 420 390"
        role="img"
        aria-label={
          interactive
            ? `World globe showing ${positionedPins.length} monitored branches`
            : 'Loading 3D Operations Globe'
        }
      >
        <defs>
          <radialGradient id="cpStaticOcean" cx="38%" cy="32%" r="68%">
            <stop offset="0%" stopColor="var(--dash-globe-ocean-center)" />
            <stop offset="100%" stopColor="var(--dash-globe-ocean-edge)" />
          </radialGradient>
          <radialGradient id="cpStaticHalo" cx="50%" cy="50%" r="54%">
            <stop offset="68%" stopColor="var(--dash-globe-halo)" />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
        </defs>

        <circle cx={CX} cy={CY} r={R + 22} fill="url(#cpStaticHalo)" />
        <circle
          cx={CX}
          cy={CY}
          r={R}
          fill="url(#cpStaticOcean)"
          stroke="var(--dash-globe-rim)"
          strokeWidth="1.4"
        />

        <g fill="none" stroke="var(--dash-globe-grid)" strokeWidth="0.75">
          {graticulePaths.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>

        <g fill="var(--dash-globe-dots)">
          {visibleDots.map((d, i) => (
            <circle key={i} cx={d.x} cy={d.y} r="1.45" opacity={d.opacity} />
          ))}
        </g>

        {interactive &&
          positionedPins.map(({ pin, x, y }) => {
            const isAlert = pin.pinState === 'alert';
            const isDuty = pin.pinState === 'duty';
            const hasDutyOverlap = isAlert && pin.guardsOnDutyCount > 0;
            const isSelected = selectedBranchId === pin.branch.id;
            const fill = isAlert
              ? 'var(--dash-pin-alert)'
              : isDuty
              ? 'var(--dash-pin-duty)'
              : 'var(--dash-pin-idle)';
            const stroke = isSelected
              ? 'var(--dash-text)'
              : hasDutyOverlap
              ? 'var(--dash-pin-duty)'
              : pin.pinState === 'idle'
              ? 'var(--dash-pin-idle-ring)'
              : 'var(--color-text-on-primary)';
            const screenPos = { x: Math.round(x), y: Math.round(y) };

            return (
              <g
                key={pin.branch.id}
                transform={`translate(${x}, ${y})`}
                className="cp-globe-pin"
                opacity={pin.dimmed ? 0.24 : 1}
                role="button"
                tabIndex={0}
                aria-label={`${pin.branch.name}: ${formatBranchStatusWords(
                  pin.guardsOnDutyCount,
                  pin.openExceptions.length
                )}`}
                onClick={() => onSelectPin?.(pin, screenPos)}
                onMouseEnter={() => onHoverPin?.(pin, screenPos)}
                onMouseLeave={() => onHoverPin?.(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPin?.(pin, screenPos);
                  }
                }}
              >
                <circle r="15" fill="transparent" />
                {isAlert && (
                  <circle
                    r="11"
                    fill="none"
                    stroke="var(--dash-pin-alert)"
                    strokeWidth="1.6"
                    className="cp-globe-pulse-ring"
                  />
                )}
                <circle
                  r={isAlert ? 6.8 : isDuty ? 6 : 5}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isSelected || hasDutyOverlap ? '2.2' : '1.8'}
                />
                {pin.openExceptions.length > 1 && (
                  <g transform="translate(8, -8)">
                    <circle
                      r="6"
                      fill="var(--dash-pin-alert)"
                      stroke="var(--color-text-on-primary)"
                      strokeWidth="1"
                    />
                    <text
                      y="2.7"
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="800"
                      fill="var(--color-text-on-primary)"
                    >
                      {pin.openExceptions.length > 9 ? '9+' : pin.openExceptions.length}
                    </text>
                  </g>
                )}
                {hasDutyOverlap && (
                  <g transform="translate(8, 7)">
                    <circle
                      r="6"
                      fill="var(--dash-pin-duty)"
                      stroke="var(--color-text-on-primary)"
                      strokeWidth="1.2"
                    />
                    <text
                      y="2.7"
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="800"
                      fill="var(--color-text-on-primary)"
                    >
                      {pin.guardsOnDutyCount > 9 ? '9+' : pin.guardsOnDutyCount}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
      </svg>
    );
  }
);

StaticEarthFallback.displayName = 'StaticEarthFallback';

export default StaticEarthFallback;
