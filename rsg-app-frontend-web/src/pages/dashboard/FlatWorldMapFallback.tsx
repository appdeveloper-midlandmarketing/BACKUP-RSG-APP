import React, { useMemo } from 'react';
import { getFlatWorldMapDots } from './globeLandData';
import {
  formatBranchStatusWords,
  parseBranchCoordinates,
  spreadOverlappingCoords,
} from './globeDataUtils';
import type { GlobePinItem, GlobeScreenPos } from './GlobeCanvas3D';
import type { DashboardBranchOption } from './dashboardTypes';

export interface FlatWorldMapFallbackProps {
  pins: GlobePinItem[];
  allBranches: DashboardBranchOption[];
  selectedBranchId: string | null;
  onHoverPin: (pin: GlobePinItem | null, pos?: GlobeScreenPos) => void;
  onSelectPin: (pin: GlobePinItem, pos?: GlobeScreenPos) => void;
}

const FlatWorldMapFallback: React.FC<FlatWorldMapFallbackProps> = React.memo(
  ({ pins, allBranches, selectedBranchId, onHoverPin, onSelectPin }) => {
    const flatDots = useMemo(() => getFlatWorldMapDots(), []);
    const W = 720;
    const H = 360;

    const toXY = (lat: number, lng: number) => ({
      x: Number((((lng + 180) / 360) * W).toFixed(1)),
      y: Number((((90 - lat) / 180) * H).toFixed(1)),
    });

    const clientArcPaths = useMemo(() => {
      const byClient = new Map<string, Array<{ lat: number; lng: number }>>();
      for (const b of allBranches) {
        const parsed = parseBranchCoordinates(b);
        if (!parsed.valid || parsed.lat === null || parsed.lng === null) continue;
        const cId = b.client_id ?? b.client?.id;
        if (!cId) continue;
        const list = byClient.get(cId);
        if (list) list.push({ lat: parsed.lat, lng: parsed.lng });
        else byClient.set(cId, [{ lat: parsed.lat, lng: parsed.lng }]);
      }
      const paths: string[] = [];
      for (const grp of byClient.values()) {
        if (grp.length < 2) continue;
        for (let i = 0; i < grp.length - 1; i++) {
          const p1 = toXY(grp[i].lat, grp[i].lng);
          const p2 = toXY(grp[i + 1].lat, grp[i + 1].lng);
          const mx = (p1.x + p2.x) / 2;
          const my =
            Math.min(p1.y, p2.y) -
            Math.min(44, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.25);
          paths.push(`M${p1.x},${p1.y} Q${mx.toFixed(1)},${my.toFixed(1)} ${p2.x},${p2.y}`);
        }
      }
      return paths;
    }, [allBranches]);

    const positionedPins = useMemo(() => {
      const validEntries: Array<{ item: GlobePinItem; id: string; lat: number; lng: number }> = [];
      for (const pin of pins) {
        const parsed = parseBranchCoordinates(pin.branch);
        if (!parsed.valid || parsed.lat === null || parsed.lng === null) continue;
        validEntries.push({ item: pin, id: pin.branch.id, lat: parsed.lat, lng: parsed.lng });
      }
      const geoSpread = spreadOverlappingCoords(validEntries).map((e) => ({
        pin: e.item,
        ...toXY(e.displayLat, e.displayLng),
      }));

      // Ensure pins within 12 SVG px never hide each other on the 2D fallback map
      const visited = new Set<number>();
      for (let i = 0; i < geoSpread.length; i++) {
        if (visited.has(i)) continue;
        const grp = [i];
        visited.add(i);
        for (let j = i + 1; j < geoSpread.length; j++) {
          if (visited.has(j)) continue;
          if (Math.hypot(geoSpread[j].x - geoSpread[i].x, geoSpread[j].y - geoSpread[i].y) < 12) {
            grp.push(j);
            visited.add(j);
          }
        }
        if (grp.length > 1) {
          const avgX = grp.reduce((s, idx) => s + geoSpread[idx].x, 0) / grp.length;
          const avgY = grp.reduce((s, idx) => s + geoSpread[idx].y, 0) / grp.length;
          const rad = 7 + Math.min(8, (grp.length - 2) * 2);
          grp.forEach((idx, k) => {
            const ang = (2 * Math.PI * k) / grp.length;
            geoSpread[idx].x = Number((avgX + rad * Math.cos(ang)).toFixed(1));
            geoSpread[idx].y = Number((avgY + rad * Math.sin(ang)).toFixed(1));
          });
        }
      }

      return geoSpread;
    }, [pins]);

    return (
      <svg
        className="dash-globe-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`World map showing ${pins.length} monitored branches`}
      >
        <rect
          x="1"
          y="1"
          width={W - 2}
          height={H - 2}
          rx="18"
          fill="var(--dash-globe-ocean-edge)"
          stroke="var(--dash-globe-rim)"
          strokeWidth="1"
        />
        {[90, 180, 270].map((y) => (
          <line
            key={`h-${y}`}
            x1="0"
            y1={y}
            x2={W}
            y2={y}
            stroke="var(--dash-globe-3d-grid)"
            strokeWidth="0.8"
          />
        ))}
        {[180, 360, 540].map((x) => (
          <line
            key={`v-${x}`}
            x1={x}
            y1="0"
            x2={x}
            y2={H}
            stroke="var(--dash-globe-3d-grid)"
            strokeWidth="0.8"
          />
        ))}

        {flatDots.map((d, i) => {
          const { x, y } = toXY(d.lat, d.lng);
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r="1.9"
              fill="var(--dash-globe-3d-dots)"
              opacity="0.58"
            />
          );
        })}

        {clientArcPaths.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="var(--dash-globe-3d-arc)"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
        ))}

        {positionedPins.map(({ pin, x, y }) => {
            const isCritical = pin.pinState === 'critical';
            const isOpen = pin.pinState === 'open';
            const isAlertPin = isCritical || isOpen;
            const isDuty = pin.pinState === 'duty';
            const hasDutyOverlap = isAlertPin && pin.guardsOnDutyCount > 0;
            const alertCount = pin.openAlerts.length;
            const isSelected = selectedBranchId === pin.branch.id;
            const fill = isAlertPin
              ? 'var(--dash-pin-alert)'
              : isDuty
              ? 'var(--dash-pin-duty)'
              : 'var(--dash-pin-idle)';
            const ringStroke = isSelected
              ? 'var(--dash-text)'
              : hasDutyOverlap
              ? 'var(--dash-pin-duty)'
              : pin.pinState === 'idle'
              ? 'var(--dash-pin-idle-ring)'
              : 'var(--dash-globe-ocean-edge)';
            const screenPos = { x: Math.round((x / W) * 460), y: Math.round((y / H) * 320) };

            return (
              <g
                key={pin.branch.id}
                transform={`translate(${x}, ${y})`}
                className="dash-globe-pin"
                opacity={pin.dimmed ? 0.25 : 1}
                role="button"
                tabIndex={0}
                aria-label={`${pin.branch.name}: ${formatBranchStatusWords(
                  pin.guardsOnDutyCount,
                  alertCount
                )}`}
                onClick={() => onSelectPin(pin, screenPos)}
                onMouseEnter={() => onHoverPin(pin, screenPos)}
                onMouseLeave={() => onHoverPin(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPin(pin, screenPos);
                  }
                }}
              >
                <circle r="14" fill="transparent" />
                {isAlertPin && (
                  <circle
                    r={isCritical ? 12 : 9.5}
                    fill="none"
                    stroke="var(--dash-pin-alert)"
                    strokeWidth="1.8"
                    className={`dash-globe-pulse-ring${isCritical ? ' is-fast' : ''}`}
                  />
                )}
                <circle
                  r={isAlertPin ? 6.5 : isDuty ? 5.8 : 5}
                  fill={fill}
                  stroke={ringStroke}
                  strokeWidth={hasDutyOverlap ? '2.2' : '1.8'}
                  className={
                    isCritical
                      ? 'dash-svg-blink-fast'
                      : isOpen
                      ? 'dash-svg-blink-slow'
                      : undefined
                  }
                />
                {alertCount > 1 && (
                  <g transform="translate(8, -8)">
                    <rect
                      x="-8"
                      y="-6"
                      width={alertCount > 99 ? 22 : alertCount > 9 ? 18 : 14}
                      height="12"
                      rx="6"
                      fill="var(--dash-pin-alert)"
                      stroke="var(--color-text-on-primary)"
                      strokeWidth="1"
                    />
                    <text
                      x={alertCount > 99 ? 3 : alertCount > 9 ? 1 : -1}
                      y="3"
                      textAnchor="middle"
                      fontSize="8"
                      fontWeight="800"
                      fill="var(--color-text-on-primary)"
                    >
                      {alertCount}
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
                      y="3"
                      textAnchor="middle"
                      fontSize="8"
                      fontWeight="800"
                      fill="var(--color-text-on-primary)"
                    >
                      {pin.guardsOnDutyCount}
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

FlatWorldMapFallback.displayName = 'FlatWorldMapFallback';

export default FlatWorldMapFallback;
