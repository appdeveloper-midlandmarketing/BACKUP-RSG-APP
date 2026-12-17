import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  Globe2,
  List,
  MapPin,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { usePageVisible } from './clockStore';
import { useSosSiren } from './useSosSiren';
import { WidgetErrorBoundary } from './WidgetErrorBoundary';
import type {
  GlobeCameraCommand,
  GlobeClusterItem,
  GlobePinItem,
  GlobePinState,
  GlobeScreenPos,
} from './GlobeCanvas3D';
import {
  getInitials,
  type DashboardAlertItem,
  type DashboardBranchOption,
  type DashboardFilters,
} from './dashboardTypes';
import {
  computeGeoFit,
  computeOverviewCenter,
  formatBranchStatusWords,
  formatMapCoverageCount,
  getFinalPinColorName,
  parseBranchCoordinates,
  type FinalPinColorName,
} from './globeDataUtils';

const LazyGlobeCanvas3D = lazy(() => import('./GlobeCanvas3D'));
const LazyFlatWorldMapFallback = lazy(() => import('./FlatWorldMapFallback'));

export type GlobeLegendFilter = 'all' | 'idle' | 'duty' | 'alerts';
export type GlobeQualityChoice = 'auto' | 'high' | 'eco';

export interface GlobeLocateRequest {
  branchId: string;
  seq: number;
}

export interface GlobeStageProps {
  branches: DashboardBranchOption[];
  allLoadedBranches?: DashboardBranchOption[];
  alerts: DashboardAlertItem[];
  acknowledgedAlerts?: DashboardAlertItem[];
  activeEmployees?: any[];
  filteredActiveEmployees?: any[];
  onDutyTotalCount?: number;
  selectedClientName?: string | null;
  filters: DashboardFilters;
  onSelectBranch: (branch: DashboardBranchOption) => void;
  highlightedBranchId?: string | null;
  locateRequest?: GlobeLocateRequest | null;
  onClearHighlight?: () => void;
  onClearFilters?: () => void;
  onAcknowledgeAlert?: (alert: DashboardAlertItem) => Promise<void>;
  onNavigate?: (path: string) => void;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

const QUALITY_STORAGE_KEY = 'rsg_globe_quality';

function readStoredQuality(): GlobeQualityChoice {
  try {
    const val = localStorage.getItem(QUALITY_STORAGE_KEY);
    if (val === 'auto' || val === 'high' || val === 'eco') return val;
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

function detectAutoEco(): boolean {
  if (typeof window === 'undefined') return false;
  const lowCores =
    typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number' &&
    navigator.hardwareConcurrency <= 2;
  const reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return lowCores || reducedMotion;
}

function getSeverityRank(alert: DashboardAlertItem): number {
  const t = (alert.type || '').toLowerCase();
  const s = (alert.severity || '').toLowerCase();
  if (t === 'sos' || s === 'critical') return 4;
  if (s === 'high') return 3;
  if (s === 'medium') return 2;
  return 1;
}

function isCriticalAlert(alert: DashboardAlertItem): boolean {
  return (
    alert.type?.toLowerCase() === 'sos' ||
    alert.severity?.toLowerCase() === 'critical'
  );
}

function formatAlertBannerText(alert: DashboardAlertItem): string {
  const branchName = alert.branch?.name || 'Monitored Site';
  const clientPart = alert.clientName ? ` (${alert.clientName})` : '';
  const typeLabel = (alert.type || 'ALERT').replace(/_/g, ' ').toUpperCase();

  if (alert.type?.toLowerCase() === 'sos') {
    const guardPart = alert.guardName ? `, ${alert.guardName}` : '';
    return `SOS at ${branchName}${clientPart}${guardPart}`;
  }
  return `${typeLabel} at ${branchName}${clientPart}${
    alert.guardName ? `, ${alert.guardName}` : ''
  } — ${alert.message}`;
}

function formatRawCoord(raw: unknown, parsed: number | null): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (parsed !== null) return parsed.toFixed(4);
  return String(raw);
}

/**
 * Ultra-lightweight static SVG Earth placeholder shown only for the brief moment
 * while the lazy Three.js 3D globe chunk is downloading.
 */
const StaticGlobeSpherePlaceholder: React.FC = React.memo(() => (
  <svg
    className="dash-globe-svg"
    viewBox="0 0 360 360"
    role="img"
    aria-label="Loading 3D Operations Globe"
    style={{ maxWidth: '340px' }}
  >
    <circle
      cx="180"
      cy="180"
      r="138"
      fill="var(--dash-globe-ocean-edge)"
      stroke="var(--dash-globe-rim)"
      strokeWidth="1.5"
    />
    <ellipse
      cx="180"
      cy="180"
      rx="138"
      ry="44"
      fill="none"
      stroke="var(--dash-globe-3d-grid)"
      strokeWidth="1"
    />
    <ellipse
      cx="180"
      cy="180"
      rx="52"
      ry="138"
      fill="none"
      stroke="var(--dash-globe-3d-grid)"
      strokeWidth="1"
    />
  </svg>
));

StaticGlobeSpherePlaceholder.displayName = 'StaticGlobeSpherePlaceholder';

export const GlobeStage: React.FC<GlobeStageProps> = React.memo(
  ({
    branches,
    allLoadedBranches,
    alerts,
    acknowledgedAlerts = [],
    activeEmployees = [],
    filteredActiveEmployees,
    onDutyTotalCount,
    selectedClientName,
    filters,
    onSelectBranch,
    highlightedBranchId,
    locateRequest,
    onClearHighlight,
    onClearFilters,
    onAcknowledgeAlert,
    onNavigate,
    isLoading = false,
    error = null,
    onRetry,
  }) => {
    const isTabVisible = usePageVisible();
    const stageRef = useRef<HTMLDivElement | null>(null);
    const [inViewport, setInViewport] = useState(true);
    const [webglUnavailable, setWebglUnavailable] = useState(false);

    // Quality selector (Auto / High / Eco) persisted in localStorage
    const [qualityChoice, setQualityChoice] = useState<GlobeQualityChoice>(readStoredQuality);
    const [autoEco] = useState<boolean>(detectAutoEco);
    const ecoMode = qualityChoice === 'eco' || (qualityChoice === 'auto' && autoEco);

    const handleQualityChange = (next: GlobeQualityChoice) => {
      setQualityChoice(next);
      try {
        localStorage.setItem(QUALITY_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
    };

    // UI states
    const [legendFilter, setLegendFilter] = useState<GlobeLegendFilter>('all');
    const [branchListOpen, setBranchListOpen] = useState(false);
    const [dataCheckOpen, setDataCheckOpen] = useState(false);
    const [hoveredCluster, setHoveredCluster] = useState<{
      cluster: GlobeClusterItem;
      pos?: GlobeScreenPos;
    } | null>(null);
    const [expandedCluster, setExpandedCluster] = useState<GlobeClusterItem | null>(null);
    const [liveClusters, setLiveClusters] = useState<GlobeClusterItem[]>([]);
    const [clickedPinCard, setClickedPinCard] = useState<GlobePinItem | null>(null);
    const [cameraCommand, setCameraCommand] = useState<GlobeCameraCommand | null>(null);
    const [ackingAlertId, setAckingAlertId] = useState<string | null>(null);
    const [alertOverrideActive, setAlertOverrideActive] = useState(false);
    const [alertOverrideBranchId, setAlertOverrideBranchId] = useState<string | null>(null);

    // Rotation pause / resume timers
    const [userIdlePaused, setUserIdlePaused] = useState(false);
    const [postClearHold, setPostClearHold] = useState(false);
    const idleTimerRef = useRef<number | null>(null);
    const resumeAfterClearTimerRef = useRef<number | null>(null);
    const alertReturnTimerRef = useRef<number | null>(null);

    // Alert stepper & session new-alert tracking
    const [focusedAlertIndex, setFocusedAlertIndex] = useState(0);
    const seenAlertIdsRef = useRef<Set<string>>(new Set());
    const initialFocusDoneRef = useRef(false);
    const hadCriticalOpenRef = useRef(false);
    const prevFilterKeyRef = useRef<string | null>(null);

    // Dev-only simulated alerts
    const [simulatedAlerts, setSimulatedAlerts] = useState<DashboardAlertItem[]>([]);
    const [simBranchId, setSimBranchId] = useState<string>('');
    const [simMenuOpen, setSimMenuOpen] = useState(false);

    // Viewport visibility observer to pause WebGL rAF when scrolled out of view
    useEffect(() => {
      const el = stageRef.current;
      if (!el || typeof IntersectionObserver === 'undefined') return;
      const obs = new IntersectionObserver(
        (entries) => {
          setInViewport(entries.some((e) => e.isIntersecting));
        },
        { threshold: 0.05 }
      );
      obs.observe(el);
      return () => obs.disconnect();
    }, []);

    // Merge real + dev-simulated alerts, sorted most critical and newest first
    const allOpenAlerts = useMemo(() => {
      const merged = import.meta.env.DEV ? [...simulatedAlerts, ...alerts] : alerts;
      return merged
        .slice()
        .sort((a, b) => {
          const rankDiff = getSeverityRank(b) - getSeverityRank(a);
          if (rankDiff !== 0) return rankDiff;
          const tb = new Date(b.created_at).getTime() || 0;
          const ta = new Date(a.created_at).getTime() || 0;
          return tb - ta;
        });
    }, [alerts, simulatedAlerts]);

    const hasCriticalOpen = useMemo(
      () => allOpenAlerts.some((a) => isCriticalAlert(a)),
      [allOpenAlerts]
    );

    const { isMuted, audioBlocked, toggleMute, unlockAudio } = useSosSiren(hasCriticalOpen);

    // Group active guards per branch from the SAME active attendance data as On duty now & Roster
    const guardsByBranch = useMemo(() => {
      const map = new Map<
        string,
        Array<{ id: string; name: string; photo_url?: string | null }>
      >();
      for (const emp of activeEmployees) {
        const bId = emp?.shift?.branch?.id ?? emp?.shift?.branch_id ?? emp?.branch_id ?? null;
        if (!bId) continue;
        const list = map.get(bId);
        const guardInfo = {
          id: emp.user?.id || emp.id,
          name: emp.user?.name || 'Security Officer',
          photo_url: emp.user?.photo_url ?? null,
        };
        if (list) list.push(guardInfo);
        else map.set(bId, [guardInfo]);
      }
      return map;
    }, [activeEmployees]);

    const openAlertsByBranch = useMemo(() => {
      const map = new Map<string, DashboardAlertItem[]>();
      for (const a of allOpenAlerts) {
        const bId = a.branch_id || a.branch?.id;
        if (!bId) continue;
        const list = map.get(bId);
        if (list) list.push(a);
        else map.set(bId, [a]);
      }
      return map;
    }, [allOpenAlerts]);

    const ackAlertsByBranch = useMemo(() => {
      const map = new Map<string, DashboardAlertItem[]>();
      for (const a of acknowledgedAlerts) {
        const bId = a.branch_id || a.branch?.id;
        if (!bId) continue;
        const list = map.get(bId);
        if (list) list.push(a);
        else map.set(bId, [a]);
      }
      return map;
    }, [acknowledgedAlerts]);

    // Build pin items for ALL branches of ALL active clients (non-exclusive status: guardsOnDuty + openAlerts)
    const allPins: GlobePinItem[] = useMemo(() => {
      return branches.map((branch) => {
        const guardsList = guardsByBranch.get(branch.id) || [];
        const openList = openAlertsByBranch.get(branch.id) || [];
        const ackList = ackAlertsByBranch.get(branch.id) || [];

        // Pin colour priority: red if openAlerts > 0, else green if guardsOnDuty > 0, else black (idle)
        let pinState: GlobePinState = 'idle';
        if (openList.some((a) => isCriticalAlert(a))) {
          pinState = 'critical';
        } else if (openList.length > 0) {
          pinState = 'open';
        } else if (guardsList.length > 0) {
          pinState = 'duty';
        }

        // Non-exclusive legend matching: a branch with both guards and alerts matches BOTH On duty and Alert
        const matchesLegend =
          legendFilter === 'all'
            ? true
            : legendFilter === 'idle'
            ? guardsList.length === 0 && openList.length === 0
            : legendFilter === 'duty'
            ? guardsList.length > 0
            : openList.length > 0;

        return {
          branch,
          guardsOnDutyCount: guardsList.length,
          guardsOnDutyList: guardsList,
          openAlerts: openList,
          acknowledgedAlerts: ackList,
          pinState,
          dimmed: !matchesLegend,
        };
      });
    }, [branches, guardsByBranch, openAlertsByBranch, ackAlertsByBranch, legendFilter]);

    // Filter pins strictly by selected Client / Branch (non-matching pins are HIDDEN, not dimmed)
    const siteFilteredPins = useMemo(() => {
      if (filters.branchId) {
        return allPins.filter((p) => p.branch.id === filters.branchId);
      }
      if (filters.clientId) {
        return allPins.filter(
          (p) => (p.branch.client_id ?? p.branch.client?.id ?? null) === filters.clientId
        );
      }
      return allPins;
    }, [allPins, filters.branchId, filters.clientId]);

    const siteFilteredBranches = useMemo(
      () => siteFilteredPins.map((p) => p.branch),
      [siteFilteredPins]
    );

    // Mappable pins within the current filter
    const siteMappablePins = useMemo(
      () => siteFilteredPins.filter((p) => parseBranchCoordinates(p.branch).valid),
      [siteFilteredPins]
    );

    // Pins actually drawn on the globe: site-filtered mappable pins (+ temporary alert override pin if outside filter)
    const globePins = useMemo(() => {
      if (
        alertOverrideActive &&
        alertOverrideBranchId &&
        !siteMappablePins.some((p) => p.branch.id === alertOverrideBranchId)
      ) {
        const overridePin = allPins.find(
          (p) => p.branch.id === alertOverrideBranchId && parseBranchCoordinates(p.branch).valid
        );
        if (overridePin) {
          return [...siteMappablePins, { ...overridePin, dimmed: false }];
        }
      }
      return siteMappablePins;
    }, [siteMappablePins, alertOverrideActive, alertOverrideBranchId, allPins]);

    const overviewCenter = useMemo(() => {
      const coords: Array<{ lat: number; lng: number }> = [];
      for (const p of allPins) {
        const parsed = parseBranchCoordinates(p.branch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          coords.push({ lat: parsed.lat, lng: parsed.lng });
        }
      }
      return computeOverviewCenter(coords);
    }, [allPins]);

    // Non-exclusive legend counts follow the active Client / Branch filter (a branch can be in both On duty and Alert)
    const legendCounts = useMemo(() => {
      return {
        all: siteFilteredPins.length,
        idle: siteFilteredPins.filter(
          (p) => p.guardsOnDutyCount === 0 && p.openAlerts.length === 0
        ).length,
        duty: siteFilteredPins.filter((p) => p.guardsOnDutyCount > 0).length,
        alerts: siteFilteredPins.filter((p) => p.openAlerts.length > 0).length,
      };
    }, [siteFilteredPins]);

    // Guards on duty summary line — uses the SAME active attendance data as On duty now & Roster
    const dutySummaryText = useMemo(() => {
      const activeList = filteredActiveEmployees ?? activeEmployees;
      const guardsCount = onDutyTotalCount !== undefined ? onDutyTotalCount : activeList.length;
      const activeBranchIds = new Set<string>();
      for (const emp of activeList) {
        const bId = emp?.shift?.branch?.id ?? emp?.shift?.branch_id ?? emp?.branch_id ?? null;
        if (bId) activeBranchIds.add(bId);
      }
      const branchCount = Math.max(
        activeBranchIds.size,
        siteFilteredPins.filter((p) => p.guardsOnDutyCount > 0).length
      );
      return `${guardsCount} ${guardsCount === 1 ? 'guard' : 'guards'} on duty across ${branchCount} ${
        branchCount === 1 ? 'branch' : 'branches'
      }`;
    }, [filteredActiveEmployees, activeEmployees, onDutyTotalCount, siteFilteredPins]);

    const activeFilterLabel = useMemo(() => {
      if (filters.branchId) {
        const br = branches.find((b) => b.id === filters.branchId);
        return br?.name || 'Selected branch';
      }
      if (filters.clientId) {
        if (selectedClientName) return selectedClientName;
        const br = branches.find(
          (b) => (b.client_id ?? b.client?.id ?? null) === filters.clientId
        );
        return br?.client?.name || 'Selected client';
      }
      return null;
    }, [filters.branchId, filters.clientId, branches, selectedClientName]);

    const coverageCountLabel = useMemo(
      () => formatMapCoverageCount(siteMappablePins.length, siteFilteredPins.length),
      [siteMappablePins.length, siteFilteredPins.length]
    );

    // Alerts matching the current filter (plus any active override alert) for the bottom banner
    const filteredBannerAlerts = useMemo(() => {
      if (!filters.clientId && !filters.branchId) return allOpenAlerts;
      const allowedBranchIds = new Set(siteFilteredPins.map((p) => p.branch.id));
      if (alertOverrideActive && alertOverrideBranchId) {
        allowedBranchIds.add(alertOverrideBranchId);
      }
      return allOpenAlerts.filter((a) => {
        const bId = a.branch_id || a.branch?.id;
        return Boolean(bId && allowedBranchIds.has(bId));
      });
    }, [
      allOpenAlerts,
      filters.clientId,
      filters.branchId,
      siteFilteredPins,
      alertOverrideActive,
      alertOverrideBranchId,
    ]);

    const filteredAckAlertsCount = useMemo(() => {
      if (!filters.clientId && !filters.branchId) return acknowledgedAlerts.length;
      const allowedBranchIds = new Set(siteFilteredPins.map((p) => p.branch.id));
      return acknowledgedAlerts.filter((a) => {
        const bId = a.branch_id || a.branch?.id;
        return Boolean(bId && allowedBranchIds.has(bId));
      }).length;
    }, [acknowledgedAlerts, filters.clientId, filters.branchId, siteFilteredPins]);

    const issueCameraCommand = useCallback(
      (cmd: Omit<GlobeCameraCommand, 'seq'>) => {
        setCameraCommand((prev) => ({
          ...cmd,
          seq: (prev?.seq ?? 0) + 1,
        }));
      },
      []
    );

    const applyFilterCameraFocus = useCallback(
      (openBranchCard = false) => {
        setExpandedCluster(null);
        if (filters.branchId) {
          const targetPin = siteFilteredPins.find((p) => p.branch.id === filters.branchId);
          if (targetPin) {
            const parsed = parseBranchCoordinates(targetPin.branch);
            if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
              issueCameraCommand({
                mode: 'branch',
                lat: parsed.lat,
                lng: parsed.lng,
              });
            }
            if (openBranchCard) {
              setClickedPinCard(targetPin);
            }
          }
          return;
        }

        if (filters.clientId) {
          const clientCoords: Array<{ lat: number; lng: number }> = [];
          for (const p of siteMappablePins) {
            const parsed = parseBranchCoordinates(p.branch);
            if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
              clientCoords.push({ lat: parsed.lat, lng: parsed.lng });
            }
          }
          if (clientCoords.length > 0) {
            const fit = computeGeoFit(clientCoords, overviewCenter);
            issueCameraCommand({
              mode: 'fit',
              lat: fit.lat,
              lng: fit.lng,
              spanRad: fit.spanRad,
            });
          }
          setClickedPinCard(null);
          return;
        }

        // All clients & all branches -> overview
        setClickedPinCard(null);
        issueCameraCommand({
          mode: 'overview',
          lat: overviewCenter.lat,
          lng: overviewCenter.lng,
        });
      },
      [
        filters.branchId,
        filters.clientId,
        siteFilteredPins,
        siteMappablePins,
        overviewCenter,
        issueCameraCommand,
      ]
    );

    const clearAlertOverrideAndReturn = useCallback(() => {
      if (alertReturnTimerRef.current !== null) {
        window.clearTimeout(alertReturnTimerRef.current);
        alertReturnTimerRef.current = null;
      }
      setAlertOverrideActive(false);
      setAlertOverrideBranchId(null);
      setFocusedAlertIndex(0);
      applyFilterCameraFocus(Boolean(filters.branchId));
    }, [applyFilterCameraFocus, filters.branchId]);

    // Pause rotation for 15s on user drag/zoom/filter reset
    const scheduleIdleResume = useCallback(() => {
      setUserIdlePaused(true);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
      idleTimerRef.current = window.setTimeout(() => {
        setUserIdlePaused(false);
        idleTimerRef.current = null;
      }, 15_000);
    }, []);

    const handleUserInteract = useCallback(() => {
      unlockAudio();
      scheduleIdleResume();
    }, [unlockAudio, scheduleIdleResume]);

    // Filter changes drive camera focus
    useEffect(() => {
      if (branches.length === 0) return;
      const key = `${filters.clientId}|${filters.branchId}`;
      if (key === prevFilterKeyRef.current) return;
      const wasFilteredBefore =
        prevFilterKeyRef.current !== null && prevFilterKeyRef.current !== '|';
      prevFilterKeyRef.current = key;

      if (alertReturnTimerRef.current !== null) {
        window.clearTimeout(alertReturnTimerRef.current);
        alertReturnTimerRef.current = null;
      }
      setAlertOverrideActive(false);
      setAlertOverrideBranchId(null);
      setFocusedAlertIndex(0);

      if (!filters.clientId && !filters.branchId) {
        applyFilterCameraFocus(false);
        // Only hold rotation for 15s when returning BACK to All from a filter (not on initial mount)
        if (wasFilteredBefore) {
          scheduleIdleResume();
        }
      } else {
        applyFilterCameraFocus(Boolean(filters.branchId));
      }
    }, [
      filters.clientId,
      filters.branchId,
      branches.length,
      applyFilterCameraFocus,
      scheduleIdleResume,
    ]);

    // 20s hold after no open critical alert remains; also return to filter focus when alert override clears
    useEffect(() => {
      if (hasCriticalOpen) {
        hadCriticalOpenRef.current = true;
        setPostClearHold(false);
        if (resumeAfterClearTimerRef.current !== null) {
          window.clearTimeout(resumeAfterClearTimerRef.current);
          resumeAfterClearTimerRef.current = null;
        }
        return;
      }

      if (hadCriticalOpenRef.current) {
        hadCriticalOpenRef.current = false;
        setPostClearHold(true);
        if (alertOverrideActive) {
          clearAlertOverrideAndReturn();
        }
        if (resumeAfterClearTimerRef.current !== null) {
          window.clearTimeout(resumeAfterClearTimerRef.current);
        }
        resumeAfterClearTimerRef.current = window.setTimeout(() => {
          setPostClearHold(false);
          resumeAfterClearTimerRef.current = null;
        }, 20_000);
      }
    }, [hasCriticalOpen, alertOverrideActive, clearAlertOverrideAndReturn]);

    useEffect(() => {
      return () => {
        if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
        if (resumeAfterClearTimerRef.current !== null) {
          window.clearTimeout(resumeAfterClearTimerRef.current);
        }
        if (alertReturnTimerRef.current !== null) {
          window.clearTimeout(alertReturnTimerRef.current);
        }
      };
    }, []);

    // New alert detection (initial load records existing IDs without breaking overview;
    // newly arriving alerts temporarily override focus, then return to filter focus)
    useEffect(() => {
      if (branches.length === 0) return;

      if (!initialFocusDoneRef.current) {
        initialFocusDoneRef.current = true;
        for (const a of allOpenAlerts) {
          seenAlertIdsRef.current.add(a.id);
        }
        return;
      }

      const newlyArrived = allOpenAlerts.filter((a) => !seenAlertIdsRef.current.has(a.id));
      if (newlyArrived.length > 0) {
        for (const a of newlyArrived) {
          seenAlertIdsRef.current.add(a.id);
        }
        const highestNew = newlyArrived[0];
        const idx = filteredBannerAlerts.findIndex((a) => a.id === highestNew.id);
        setFocusedAlertIndex(idx >= 0 ? idx : 0);
        const bId = highestNew.branch_id || highestNew.branch?.id;
        const targetPin = bId ? allPins.find((p) => p.branch.id === bId) : undefined;
        if (targetPin) {
          const parsed = parseBranchCoordinates(targetPin.branch);
          if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
            setAlertOverrideActive(true);
            setAlertOverrideBranchId(targetPin.branch.id);
            setExpandedCluster(null);
            issueCameraCommand({
              mode: 'branch',
              lat: parsed.lat,
              lng: parsed.lng,
            });
            // Non-critical new alerts temporarily focus and then return to the filter focus
            if (!isCriticalAlert(highestNew)) {
              if (alertReturnTimerRef.current !== null) {
                window.clearTimeout(alertReturnTimerRef.current);
              }
              alertReturnTimerRef.current = window.setTimeout(() => {
                alertReturnTimerRef.current = null;
                clearAlertOverrideAndReturn();
              }, 12_000);
            }
          }
        }
      }
    }, [
      allOpenAlerts,
      filteredBannerAlerts,
      branches.length,
      allPins,
      issueCameraCommand,
      clearAlertOverrideAndReturn,
    ]);

    // Locate button click from UrgentAlertsCard (temporarily overrides focus, then returns)
    useEffect(() => {
      if (!locateRequest) return;
      const targetPin = allPins.find((p) => p.branch.id === locateRequest.branchId);
      if (targetPin) {
        const parsed = parseBranchCoordinates(targetPin.branch);
        setAlertOverrideActive(true);
        setAlertOverrideBranchId(targetPin.branch.id);
        setExpandedCluster(null);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          issueCameraCommand({
            mode: 'branch',
            lat: parsed.lat,
            lng: parsed.lng,
          });
        }
        setClickedPinCard(targetPin);
        if (alertReturnTimerRef.current !== null) {
          window.clearTimeout(alertReturnTimerRef.current);
          alertReturnTimerRef.current = null;
        }
      }
      const alertIdx = filteredBannerAlerts.findIndex(
        (a) => (a.branch_id || a.branch?.id) === locateRequest.branchId
      );
      if (alertIdx >= 0) {
        setFocusedAlertIndex(alertIdx);
      }
      scheduleIdleResume();
    }, [locateRequest, allPins, filteredBannerAlerts, issueCameraCommand, scheduleIdleResume]);

    // Sync clickedPinCard when live counts/alerts change (functional update so a same-commit close is never overwritten)
    useEffect(() => {
      setClickedPinCard((prev) => {
        if (!prev) return null;
        const fresh = allPins.find((p) => p.branch.id === prev.branch.id);
        if (!fresh) return null;
        return fresh === prev ? prev : fresh;
      });
    }, [allPins]);

    // Auto-close expanded cluster card once zooming splits the cluster into individual pins
    const handleClustersChange = useCallback((nextClusters: GlobeClusterItem[]) => {
      setLiveClusters(nextClusters);
      setExpandedCluster((prev) => {
        if (!prev) return null;
        const prevIds = prev.pins.map((p) => p.branch.id);
        const stillMerged = nextClusters.find(
          (c) => c.pins.length > 1 && prevIds.some((id) => c.pins.some((p) => p.branch.id === id))
        );
        return stillMerged ?? null;
      });
    }, []);

    const safeAlertIdx =
      filteredBannerAlerts.length > 0
        ? Math.min(focusedAlertIndex, filteredBannerAlerts.length - 1)
        : 0;
    const focusedAlert = filteredBannerAlerts[safeAlertIdx] || null;

    const focusAlertAtIndex = (idx: number) => {
      setFocusedAlertIndex(idx);
      const target = filteredBannerAlerts[idx];
      const bId = target?.branch_id || target?.branch?.id;
      const targetPin = bId ? allPins.find((p) => p.branch.id === bId) : undefined;
      if (targetPin) {
        const parsed = parseBranchCoordinates(targetPin.branch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          setAlertOverrideActive(true);
          setAlertOverrideBranchId(targetPin.branch.id);
          setExpandedCluster(null);
          issueCameraCommand({
            mode: 'branch',
            lat: parsed.lat,
            lng: parsed.lng,
          });
        }
      }
    };

    const handlePrevAlert = () => {
      if (filteredBannerAlerts.length <= 1) return;
      focusAlertAtIndex(
        (safeAlertIdx - 1 + filteredBannerAlerts.length) % filteredBannerAlerts.length
      );
    };

    const handleNextAlert = () => {
      if (filteredBannerAlerts.length <= 1) return;
      focusAlertAtIndex((safeAlertIdx + 1) % filteredBannerAlerts.length);
    };

    const handleAcknowledge = async () => {
      if (!focusedAlert || ackingAlertId) return;
      unlockAudio();
      if (focusedAlert.id.startsWith('sim-')) {
        setSimulatedAlerts((prev) => prev.filter((a) => a.id !== focusedAlert.id));
        if (filteredBannerAlerts.length <= 1) {
          clearAlertOverrideAndReturn();
        }
        return;
      }
      if (!onAcknowledgeAlert) return;
      setAckingAlertId(focusedAlert.id);
      try {
        await onAcknowledgeAlert(focusedAlert);
        if (filteredBannerAlerts.length <= 1) {
          clearAlertOverrideAndReturn();
        }
      } finally {
        setAckingAlertId(null);
      }
    };

    const handleOpenAlert = () => {
      if (!focusedAlert || !onNavigate) return;
      if (focusedAlert.sosId) {
        onNavigate(`/sos/${encodeURIComponent(focusedAlert.sosId)}`);
      } else {
        const bId = focusedAlert.branch_id || focusedAlert.branch?.id;
        onNavigate(bId ? `/alerts?branch_id=${encodeURIComponent(bId)}` : '/alerts');
      }
    };

    const handleHoverCluster = useCallback(
      (cluster: GlobeClusterItem | null, pos?: GlobeScreenPos) => {
        setHoveredCluster(cluster ? { cluster, pos } : null);
      },
      []
    );

    const handleClickCluster = useCallback(
      (cluster: GlobeClusterItem) => {
        unlockAudio();
        scheduleIdleResume();
        if (cluster.pins.length > 1) {
          // Expand the numbered cluster card AND zoom closer so pins split automatically
          setClickedPinCard(null);
          setExpandedCluster(cluster);
          issueCameraCommand({
            mode: 'cluster',
            lat: cluster.lat,
            lng: cluster.lng,
          });
          return;
        }
        const pin = cluster.primaryPin;
        setExpandedCluster(null);
        setClickedPinCard(pin);
        const parsed = parseBranchCoordinates(pin.branch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          issueCameraCommand({
            mode: 'branch',
            lat: parsed.lat,
            lng: parsed.lng,
          });
        }
      },
      [unlockAudio, scheduleIdleResume, issueCameraCommand]
    );

    const handleCloseBranchCard = useCallback(() => {
      setClickedPinCard(null);
      if (alertOverrideActive) {
        clearAlertOverrideAndReturn();
      }
    }, [alertOverrideActive, clearAlertOverrideAndReturn]);

    const handleResetView = () => {
      setClickedPinCard(null);
      setExpandedCluster(null);
      setLegendFilter('all');
      onClearHighlight?.();
      if (alertOverrideActive) {
        clearAlertOverrideAndReturn();
      } else {
        applyFilterCameraFocus(Boolean(filters.branchId));
      }
      if (!filters.clientId && !filters.branchId) {
        scheduleIdleResume();
      }
    };

    const handleSimulateAlert = () => {
      if (!import.meta.env.DEV || branches.length === 0) return;
      unlockAudio();
      const targetBranch =
        branches.find((b) => b.id === (simBranchId || branches[0].id)) || branches[0];
      const simId = `sim-${Date.now()}`;
      const simAlert: DashboardAlertItem = {
        id: simId,
        type: 'sos',
        severity: 'critical',
        status: 'open',
        message: 'Simulated panic SOS trigger (dev test)',
        branch_id: targetBranch.id,
        created_at: new Date().toISOString(),
        branch: {
          id: targetBranch.id,
          name: targetBranch.name,
          address: targetBranch.address,
        },
        guardName: 'Dev Test Officer',
        clientName: targetBranch.client?.name ?? null,
      };
      setSimulatedAlerts((prev) => [simAlert, ...prev]);
      setSimMenuOpen(false);
    };

    const autoRotateEnabled =
      !ecoMode &&
      !userIdlePaused &&
      !postClearHold &&
      !hasCriticalOpen &&
      !alertOverrideActive &&
      !filters.clientId &&
      !filters.branchId &&
      !clickedPinCard &&
      !expandedCluster &&
      !branchListOpen;

    const activeSelectedBranchId =
      clickedPinCard?.branch.id || highlightedBranchId || filters.branchId || null;

    // Dev-only diagnostic rows for EVERY loaded branch
    const devCheckRows = useMemo(() => {
      if (!import.meta.env.DEV) return [];
      const source = allLoadedBranches && allLoadedBranches.length > 0 ? allLoadedBranches : branches;
      const activeBranchIds = new Set(branches.map((b) => b.id));
      const pinByBranchId = new Map<string, GlobePinItem>();
      for (const p of allPins) pinByBranchId.set(p.branch.id, p);

      const clusterSizeByBranchId = new Map<string, number>();
      for (const c of liveClusters) {
        for (const p of c.pins) {
          clusterSizeByBranchId.set(p.branch.id, c.pins.length);
        }
      }

      return source.map((b) => {
        const parsed = parseBranchCoordinates(b);
        const cId = b.client_id ?? b.client?.id ?? null;
        const clientLabel = b.client?.name || cId || 'No client';
        const clientStatus = b.client?.status;
        const pin = pinByBranchId.get(b.id);
        const guardsCount = pin ? pin.guardsOnDutyCount : (guardsByBranch.get(b.id)?.length ?? 0);
        const openAlertsCount = pin
          ? pin.openAlerts.length
          : (openAlertsByBranch.get(b.id)?.length ?? 0);
        const finalPinColor: FinalPinColorName = getFinalPinColorName(openAlertsCount, guardsCount);

        let drawState = 'Drawn';
        let isDrawn = true;

        if (!activeBranchIds.has(b.id)) {
          isDrawn = false;
          drawState = `Client is ${clientStatus || 'inactive'}`;
        } else if (!parsed.valid) {
          isDrawn = false;
          drawState = parsed.reason || 'Invalid coordinates';
        } else if (
          filters.branchId &&
          b.id !== filters.branchId &&
          !(alertOverrideActive && alertOverrideBranchId === b.id)
        ) {
          isDrawn = false;
          drawState = 'Hidden by branch filter';
        } else if (
          !filters.branchId &&
          filters.clientId &&
          cId !== filters.clientId &&
          !(alertOverrideActive && alertOverrideBranchId === b.id)
        ) {
          isDrawn = false;
          drawState = 'Hidden by client filter';
        } else {
          const clusterSize = clusterSizeByBranchId.get(b.id);
          if (webglUnavailable) {
            drawState = 'Drawn (2D map)';
          } else if (clusterSize && clusterSize > 1) {
            drawState = `Drawn (cluster of ${clusterSize})`;
          } else if (clusterSize === 1) {
            drawState = 'Drawn';
          } else if (liveClusters.length > 0) {
            drawState = 'Drawn (far hemisphere — rotate to view)';
          } else {
            drawState = 'Drawn';
          }
        }

        return {
          id: b.id,
          name: b.name,
          client:
            clientStatus && clientStatus !== 'active'
              ? `${clientLabel} (${clientStatus})`
              : clientLabel,
          latText: formatRawCoord(b.lat, parsed.lat),
          lngText: formatRawCoord(b.lng, parsed.lng),
          guardsCount,
          openAlertsCount,
          pinColor: isDrawn ? finalPinColor : ('—' as FinalPinColorName | '—'),
          drawState,
          isDrawn,
        };
      });
    }, [
      allLoadedBranches,
      branches,
      allPins,
      guardsByBranch,
      openAlertsByBranch,
      liveClusters,
      filters.branchId,
      filters.clientId,
      alertOverrideActive,
      alertOverrideBranchId,
      webglUnavailable,
    ]);

    const liveMapPath = filters.branchId
      ? `/live-map?branch_id=${encodeURIComponent(filters.branchId)}`
      : '/live-map';

    const stageSummaryAria = `3D Operations Globe: ${coverageCountLabel}, ${legendCounts.duty} on duty, ${legendCounts.idle} idle, ${filteredBannerAlerts.length} open alerts.`;

    return (
      <section
        className="dash-card dash-globe-card dash-enter"
        style={{ '--stagger': 2 } as React.CSSProperties}
        aria-label={stageSummaryAria}
      >
        <div className="dash-panel-header dash-globe-header">
          <div style={{ minWidth: 0 }}>
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Live sites</h2>
              <span className="dash-live-chip-sm">
                <span
                  className="dash-dot-core"
                  style={{ backgroundColor: 'var(--color-success)' }}
                />
                <span>Live</span>
              </span>
              <span
                className={`dash-chip-neutral dash-num dash-globe-coverage-chip${
                  siteMappablePins.length < siteFilteredPins.length ? ' is-warn' : ''
                }`}
                data-testid="globe-coverage-count"
              >
                {coverageCountLabel}
              </span>
            </div>
            <p className="dash-section-sub dash-num">{dutySummaryText}</p>
          </div>

          <div className="dash-globe-head-actions">
            <label className="dash-quality-wrap" title="Globe rendering quality">
              <span className="dash-quality-lbl">Quality:</span>
              <select
                className="dash-quality-select"
                aria-label="Globe rendering quality"
                value={qualityChoice}
                onChange={(e) => handleQualityChange(e.target.value as GlobeQualityChoice)}
              >
                <option value="auto">Auto</option>
                <option value="high">High</option>
                <option value="eco">Eco</option>
              </select>
            </label>

            <button
              type="button"
              className="dash-link-btn"
              onClick={handleResetView}
              title="Reset globe camera to current filter overview"
            >
              <RotateCcw size={13} />
              <span>Reset view</span>
            </button>

            <button
              type="button"
              className={`dash-link-btn${branchListOpen ? ' is-active-pill' : ''}`}
              aria-expanded={branchListOpen}
              onClick={() => setBranchListOpen((v) => !v)}
            >
              <List size={13} />
              <span>Branch list</span>
            </button>

            {import.meta.env.DEV && (
              <button
                type="button"
                className={`dash-link-btn${dataCheckOpen ? ' is-active-pill' : ''}`}
                aria-expanded={dataCheckOpen}
                onClick={() => setDataCheckOpen((v) => !v)}
              >
                <Database size={13} />
                <span>Data check</span>
              </button>
            )}

            {import.meta.env.DEV && branches.length > 0 && (
              <button
                type="button"
                className="dash-link-btn"
                onClick={() => setSimMenuOpen((v) => !v)}
              >
                <AlertTriangle size={13} />
                <span>Simulate alert</span>
              </button>
            )}

            {onNavigate && (
              <button
                type="button"
                className="dash-link-btn"
                onClick={() => onNavigate(liveMapPath)}
              >
                <span>View details</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Active Client/Branch Filter Indicator Chip with Show All */}
        {activeFilterLabel && (
          <div className="dash-globe-filter-bar" role="status">
            <span className="dash-globe-filter-chip dash-num">
              Showing: <strong>{activeFilterLabel}</strong>, {siteFilteredPins.length} of{' '}
              {allPins.length} {allPins.length === 1 ? 'branch' : 'branches'}
            </span>
            {onClearFilters && (
              <button
                type="button"
                className="dash-show-all-btn"
                onClick={onClearFilters}
              >
                Show all
              </button>
            )}
          </div>
        )}

        {/* Legend Chips with Overlapping Counts & Toggles */}
        <div className="dash-globe-toolbar">
          <div className="dash-legend-toggles" role="group" aria-label="Filter globe pins by status">
            <button
              type="button"
              aria-pressed={legendFilter === 'all'}
              className={`dash-legend-chip${legendFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setLegendFilter('all')}
            >
              <Globe2 size={12} />
              <span className="dash-num">All ({legendCounts.all})</span>
            </button>
            <button
              type="button"
              aria-pressed={legendFilter === 'idle'}
              className={`dash-legend-chip${legendFilter === 'idle' ? ' is-active' : ''}`}
              onClick={() => setLegendFilter((f) => (f === 'idle' ? 'all' : 'idle'))}
            >
              <span className="dash-legend-dot is-idle" aria-hidden="true" />
              <span className="dash-num">Idle ({legendCounts.idle})</span>
            </button>
            <button
              type="button"
              aria-pressed={legendFilter === 'duty'}
              className={`dash-legend-chip${legendFilter === 'duty' ? ' is-active' : ''}`}
              onClick={() => setLegendFilter((f) => (f === 'duty' ? 'all' : 'duty'))}
            >
              <span className="dash-legend-dot is-duty" aria-hidden="true" />
              <span className="dash-num">On duty ({legendCounts.duty})</span>
            </button>
            <button
              type="button"
              aria-pressed={legendFilter === 'alerts'}
              className={`dash-legend-chip${legendFilter === 'alerts' ? ' is-active' : ''}`}
              onClick={() => setLegendFilter((f) => (f === 'alerts' ? 'all' : 'alerts'))}
            >
              <span className="dash-legend-dot is-alert" aria-hidden="true" />
              <span className="dash-num">Alert ({legendCounts.alerts})</span>
            </button>
            <span className="dash-legend-note">A branch can be in both</span>
          </div>

          {hasCriticalOpen && (
            <button
              type="button"
              className="dash-mute-btn"
              onClick={() => {
                unlockAudio();
                toggleMute();
              }}
              aria-pressed={isMuted}
              aria-label={isMuted ? 'Unmute SOS siren' : 'Mute SOS siren'}
              title={
                audioBlocked && !isMuted
                  ? 'Click to enable alert audio'
                  : isMuted
                  ? 'Unmute SOS siren'
                  : 'Mute SOS siren'
              }
            >
              {isMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              <span>{isMuted ? 'Muted' : audioBlocked ? 'Enable audio' : 'Siren on'}</span>
            </button>
          )}
        </div>

        {/* Dev-Only Simulate Alert Drawer */}
        {import.meta.env.DEV && simMenuOpen && branches.length > 0 && (
          <div className="dash-dev-sim-bar">
            <select
              className="dash-select"
              aria-label="Choose branch for simulated alert"
              value={simBranchId || branches[0].id}
              onChange={(e) => setSimBranchId(e.target.value)}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <button type="button" className="dash-banner-ack-btn" onClick={handleSimulateAlert}>
              Trigger Dev SOS
            </button>
            {simulatedAlerts.length > 0 && (
              <button
                type="button"
                className="dash-link-btn"
                onClick={() => setSimulatedAlerts([])}
              >
                Clear simulated
              </button>
            )}
          </div>
        )}

        {/* Dev-Only Data Check Panel (strictly hidden in production) */}
        {import.meta.env.DEV && dataCheckOpen && (
          <div
            className="dash-dev-check-panel"
            role="region"
            aria-label="Development branch data check"
          >
            <div className="dash-dev-check-head">
              <span className="dash-micro-label">
                DEV DATA CHECK &bull; {devCheckRows.length} loaded &bull; {siteMappablePins.length}{' '}
                plotted
              </span>
              <button
                type="button"
                className="dash-float-close"
                aria-label="Close dev data check panel"
                onClick={() => setDataCheckOpen(false)}
              >
                <X size={13} />
              </button>
            </div>
            <div className="dash-dev-check-table-wrap">
              <table className="dash-dev-check-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Branch</th>
                    <th>Client</th>
                    <th>Lat</th>
                    <th>Lng</th>
                    <th>Guards</th>
                    <th>Alerts</th>
                    <th>Pin colour</th>
                    <th>Map / Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {devCheckRows.length === 0 ? (
                    <tr>
                      <td colSpan={9}>No branches loaded.</td>
                    </tr>
                  ) : (
                    devCheckRows.map((row) => (
                      <tr key={row.id} className={row.isDrawn ? undefined : 'is-not-drawn'}>
                        <td className="dash-num dash-dev-mono" title={row.id}>
                          {row.id.length > 10 ? `${row.id.slice(0, 8)}…` : row.id}
                        </td>
                        <td>{row.name}</td>
                        <td>{row.client}</td>
                        <td className="dash-num">{row.latText}</td>
                        <td className="dash-num">{row.lngText}</td>
                        <td className="dash-num">{row.guardsCount}</td>
                        <td className="dash-num">{row.openAlertsCount}</td>
                        <td>
                          {row.pinColor !== '—' ? (
                            <span className="dash-dev-color-cell">
                              <span
                                className={`dash-legend-dot ${
                                  row.pinColor === 'Red'
                                    ? 'is-alert'
                                    : row.pinColor === 'Green'
                                    ? 'is-duty'
                                    : 'is-idle'
                                }`}
                                aria-hidden="true"
                              />
                              <span>{row.pinColor}</span>
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className={row.isDrawn ? 'is-ok-cell' : 'is-warn-cell'}>
                          {row.drawState}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Accessible Keyboard & Screen Reader Branch List (follows filter, includes missing-coord branches with warning) */}
        {branchListOpen ? (
          <div className="dash-branch-a11y-list" role="region" aria-label="Branch status list">
            {siteFilteredPins.length === 0 ? (
              <div className="dash-state-box">
                <p className="dash-state-text">No branches match the current filter.</p>
              </div>
            ) : (
              siteFilteredPins.map((pin) => {
                const parsed = parseBranchCoordinates(pin.branch);
                const coordsOk = parsed.valid && parsed.lat !== null && parsed.lng !== null;
                const dotClass =
                  pin.pinState === 'critical' ||
                  pin.pinState === 'open' ||
                  pin.pinState === 'acknowledged'
                    ? 'is-alert'
                    : pin.pinState === 'duty'
                    ? 'is-duty'
                    : 'is-idle';

                return (
                  <button
                    key={pin.branch.id}
                    type="button"
                    className={`dash-branch-a11y-row${pin.dimmed ? ' is-dimmed' : ''}`}
                    onClick={() => {
                      setBranchListOpen(false);
                      setExpandedCluster(null);
                      setClickedPinCard(pin);
                      if (coordsOk && parsed.lat !== null && parsed.lng !== null) {
                        issueCameraCommand({
                          mode: 'branch',
                          lat: parsed.lat,
                          lng: parsed.lng,
                        });
                      }
                    }}
                  >
                    <div className="dash-branch-a11y-main">
                      <div className="dash-branch-a11y-title">
                        <span className={`dash-legend-dot ${dotClass}`} aria-hidden="true" />
                        <strong>{pin.branch.name}</strong>
                        {!coordsOk && (
                          <span
                            className="dash-no-loc-badge"
                            title={parsed.reason || 'Missing or invalid coordinates'}
                          >
                            <AlertTriangle size={11} aria-hidden="true" />
                            <span>No location</span>
                          </span>
                        )}
                      </div>
                      <span>
                        {pin.branch.client?.name || 'Client'} &bull;{' '}
                        {formatBranchStatusWords(pin.guardsOnDutyCount, pin.openAlerts.length)}
                      </span>
                    </div>
                    <div className="dash-branch-a11y-badges">
                      {pin.guardsOnDutyCount > 0 && (
                        <span className="badge badge-success dash-num">
                          On duty ({pin.guardsOnDutyCount})
                        </span>
                      )}
                      {pin.openAlerts.length > 0 && (
                        <span className="badge badge-danger dash-num">
                          Alert ({pin.openAlerts.length})
                        </span>
                      )}
                      {pin.guardsOnDutyCount === 0 && pin.openAlerts.length === 0 && (
                        <span className="badge badge-neutral">Idle</span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : error ? (
          <div className="dash-state-box" role="alert">
            <p className="dash-state-text">{error}</p>
            {onRetry && (
              <button type="button" className="dash-retry-btn" onClick={onRetry}>
                <RefreshCw size={13} />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : isLoading && branches.length === 0 ? (
          <div ref={stageRef} className="dash-globe-stage" aria-label="Loading live sites globe">
            <div
              className="dash-skel"
              style={{ width: '320px', height: '320px', borderRadius: '50%' }}
            />
          </div>
        ) : branches.length === 0 ? (
          <div ref={stageRef} className="dash-globe-stage">
            <div className="dash-state-box">
              <div className="dash-empty-icon">
                <Globe2 size={22} />
              </div>
              <p className="dash-state-text">No active client branches available.</p>
            </div>
          </div>
        ) : (
          <div ref={stageRef} className="dash-globe-stage">
            {webglUnavailable ? (
              <Suspense fallback={<StaticGlobeSpherePlaceholder />}>
                <LazyFlatWorldMapFallback
                  pins={globePins}
                  allBranches={siteFilteredBranches}
                  selectedBranchId={activeSelectedBranchId}
                  onHoverPin={(pin, pos) =>
                    setHoveredCluster(
                      pin
                        ? {
                            cluster: {
                              key: pin.branch.id,
                              pins: [pin],
                              primaryPin: pin,
                              pinState: pin.pinState,
                              totalGuardsOnDuty: pin.guardsOnDutyCount,
                              totalOpenAlerts: pin.openAlerts.length,
                              dimmed: pin.dimmed,
                              lat: parseBranchCoordinates(pin.branch).lat ?? 0,
                              lng: parseBranchCoordinates(pin.branch).lng ?? 0,
                              worldPos: null as any,
                            },
                            pos,
                          }
                        : null
                    )
                  }
                  onSelectPin={(pin) => {
                    setExpandedCluster(null);
                    setClickedPinCard(pin);
                  }}
                />
              </Suspense>
            ) : (
              <WidgetErrorBoundary
                fallback={
                  <Suspense fallback={<StaticGlobeSpherePlaceholder />}>
                    <LazyFlatWorldMapFallback
                      pins={globePins}
                      allBranches={siteFilteredBranches}
                      selectedBranchId={activeSelectedBranchId}
                      onHoverPin={() => {}}
                      onSelectPin={(pin) => {
                        setExpandedCluster(null);
                        setClickedPinCard(pin);
                      }}
                    />
                  </Suspense>
                }
              >
                <Suspense fallback={<StaticGlobeSpherePlaceholder />}>
                  <LazyGlobeCanvas3D
                    pins={globePins}
                    allActiveBranchesForArcs={siteFilteredBranches}
                    initialCenter={overviewCenter}
                    ecoMode={ecoMode}
                    selectedBranchId={activeSelectedBranchId}
                    cameraCommand={cameraCommand}
                    autoRotateEnabled={autoRotateEnabled}
                    isStageVisible={isTabVisible && inViewport}
                    onHoverCluster={handleHoverCluster}
                    onClickCluster={handleClickCluster}
                    onClustersChange={handleClustersChange}
                    onUserInteract={handleUserInteract}
                    onWebGLUnavailable={() => setWebglUnavailable(true)}
                  />
                </Suspense>
              </WidgetErrorBoundary>
            )}

            {/* Hover Tooltip */}
            {hoveredCluster && !clickedPinCard && !expandedCluster && (
              <div
                className="dash-globe-pin-chip"
                style={
                  hoveredCluster.pos
                    ? {
                        left: `${Math.min(Math.max(hoveredCluster.pos.x, 90), 380)}px`,
                        top: `${Math.max(hoveredCluster.pos.y - 38, 6)}px`,
                      }
                    : undefined
                }
                role="status"
                aria-live="polite"
              >
                <MapPin
                  size={12}
                  style={{
                    color:
                      hoveredCluster.cluster.pinState === 'critical' ||
                      hoveredCluster.cluster.pinState === 'open'
                        ? 'var(--dash-red-accent)'
                        : hoveredCluster.cluster.pinState === 'duty'
                        ? 'var(--dash-pin-duty)'
                        : 'var(--dash-text-muted)',
                    flexShrink: 0,
                  }}
                />
                {hoveredCluster.cluster.pins.length > 1 ? (
                  <span>
                    <strong>{hoveredCluster.cluster.pins.length} branches here</strong> &bull;{' '}
                    {formatBranchStatusWords(
                      hoveredCluster.cluster.totalGuardsOnDuty,
                      hoveredCluster.cluster.totalOpenAlerts
                    )}{' '}
                    &bull; Click to expand
                  </span>
                ) : (
                  <span>
                    <strong>{hoveredCluster.cluster.primaryPin.branch.name}</strong>
                    {hoveredCluster.cluster.primaryPin.branch.client?.name
                      ? ` • ${hoveredCluster.cluster.primaryPin.branch.client.name}`
                      : ''}
                    {` • ${formatBranchStatusWords(
                      hoveredCluster.cluster.primaryPin.guardsOnDutyCount,
                      hoveredCluster.cluster.primaryPin.openAlerts.length
                    )}`}
                  </span>
                )}
              </div>
            )}

            {/* Cluster Expansion Card (opens when clicking a merged <12px numbered pin) */}
            {expandedCluster && !clickedPinCard && (
              <div
                className="dash-globe-float-card"
                role="dialog"
                aria-label={`${expandedCluster.pins.length} nearby branches`}
              >
                <div className="dash-float-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="dash-float-title">
                      {expandedCluster.pins.length} branches in this area
                    </div>
                    <div className="dash-float-sub">
                      Select a branch or zoom in to separate pins
                    </div>
                  </div>
                  <button
                    type="button"
                    className="dash-float-close"
                    aria-label="Close cluster list"
                    onClick={() => setExpandedCluster(null)}
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="dash-cluster-expand-list">
                  {expandedCluster.pins.map((pin) => {
                    const dotClass =
                      pin.pinState === 'critical' ||
                      pin.pinState === 'open' ||
                      pin.pinState === 'acknowledged'
                        ? 'is-alert'
                        : pin.pinState === 'duty'
                        ? 'is-duty'
                        : 'is-idle';
                    return (
                      <button
                        key={pin.branch.id}
                        type="button"
                        className="dash-cluster-expand-item"
                        onClick={() => {
                          setExpandedCluster(null);
                          setClickedPinCard(pin);
                          const parsed = parseBranchCoordinates(pin.branch);
                          if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
                            issueCameraCommand({
                              mode: 'branch',
                              lat: parsed.lat,
                              lng: parsed.lng,
                            });
                          }
                        }}
                      >
                        <span className={`dash-legend-dot ${dotClass}`} aria-hidden="true" />
                        <span className="dash-cluster-expand-text">
                          <strong>{pin.branch.name}</strong>
                          <span>
                            {pin.branch.client?.name || 'Client'} &bull;{' '}
                            {formatBranchStatusWords(pin.guardsOnDutyCount, pin.openAlerts.length)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Click Floating Glass Card */}
            {clickedPinCard && (
              <div
                className="dash-globe-float-card"
                role="dialog"
                aria-label={`Branch details for ${clickedPinCard.branch.name}`}
              >
                <div className="dash-float-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="dash-float-title">{clickedPinCard.branch.name}</div>
                    <div className="dash-float-sub">
                      {clickedPinCard.branch.client?.name || 'Client Site'} &bull;{' '}
                      <strong>
                        {formatBranchStatusWords(
                          clickedPinCard.guardsOnDutyCount,
                          clickedPinCard.openAlerts.length
                        )}
                      </strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="dash-float-close"
                    aria-label="Close branch card"
                    onClick={handleCloseBranchCard}
                  >
                    <X size={14} />
                  </button>
                </div>

                {!parseBranchCoordinates(clickedPinCard.branch).valid && (
                  <div className="dash-no-loc-badge">
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>
                      No location ({parseBranchCoordinates(clickedPinCard.branch).reason})
                    </span>
                  </div>
                )}

                {clickedPinCard.branch.address && (
                  <div className="dash-float-addr">{clickedPinCard.branch.address}</div>
                )}

                <div className="dash-float-metrics">
                  <span className="dash-chip-neutral dash-num">
                    <Users size={11} />
                    {clickedPinCard.guardsOnDutyCount} guards on duty
                  </span>
                  <span
                    className={`dash-chip-neutral dash-num${
                      clickedPinCard.openAlerts.length > 0 ? ' is-red' : ''
                    }`}
                  >
                    <ShieldAlert size={11} />
                    {clickedPinCard.openAlerts.length} open alerts
                  </span>
                </div>

                {/* Guards on duty with avatars */}
                {clickedPinCard.guardsOnDutyList.length > 0 && (
                  <div className="dash-float-guards">
                    {clickedPinCard.guardsOnDutyList.slice(0, 4).map((g) => (
                      <div key={g.id} className="dash-float-guard-chip" title={g.name}>
                        {g.photo_url ? (
                          <img
                            src={g.photo_url}
                            alt={g.name}
                            width={20}
                            height={20}
                            className="dash-float-guard-img"
                          />
                        ) : (
                          <span className="dash-float-guard-init" aria-hidden="true">
                            {getInitials(g.name, 'SO')}
                          </span>
                        )}
                        <span className="dash-float-guard-name">{g.name}</span>
                      </div>
                    ))}
                    {clickedPinCard.guardsOnDutyList.length > 4 && (
                      <span className="dash-chip-neutral dash-num">
                        +{clickedPinCard.guardsOnDutyList.length - 4}
                      </span>
                    )}
                  </div>
                )}

                <div className="dash-float-actions">
                  <button
                    type="button"
                    className="dash-ack-btn"
                    onClick={() => {
                      onSelectBranch(clickedPinCard.branch);
                      onNavigate?.('/branches');
                    }}
                  >
                    Open branch
                  </button>
                  <button
                    type="button"
                    className="dash-ack-btn"
                    onClick={() =>
                      onNavigate?.(
                        `/alerts?branch_id=${encodeURIComponent(clickedPinCard.branch.id)}`
                      )
                    }
                  >
                    View alerts
                  </button>
                  <button
                    type="button"
                    className="dash-ack-btn is-primary"
                    onClick={() =>
                      onNavigate?.(
                        `/live-map?branch_id=${encodeURIComponent(clickedPinCard.branch.id)}`
                      )
                    }
                  >
                    Live Map
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Alert Banner (strictly 1-line ellipsis inside card padding, never overflows) */}
        {focusedAlert ? (
          <div
            className="dash-globe-banner is-alert"
            role="region"
            aria-label="Focused active alert"
          >
            <div className="dash-globe-banner-left">
              <span className="dash-banner-icon" aria-hidden="true">
                <ShieldAlert size={15} />
              </span>
              <span
                className="dash-banner-text"
                title={formatAlertBannerText(focusedAlert)}
              >
                {formatAlertBannerText(focusedAlert)}
              </span>
            </div>

            <div className="dash-banner-actions">
              {filteredBannerAlerts.length > 1 && (
                <div className="dash-alert-stepper" aria-label="Alert navigation">
                  <button
                    type="button"
                    className="dash-step-btn"
                    aria-label="Previous alert"
                    onClick={handlePrevAlert}
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span className="dash-step-label dash-num">
                    {safeAlertIdx + 1} of {filteredBannerAlerts.length}
                  </span>
                  <button
                    type="button"
                    className="dash-step-btn"
                    aria-label="Next alert"
                    onClick={handleNextAlert}
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              )}

              {onAcknowledgeAlert && (
                <button
                  type="button"
                  className="dash-banner-ack-btn"
                  disabled={ackingAlertId === focusedAlert.id}
                  onClick={handleAcknowledge}
                  aria-label="Acknowledge alert"
                  title="Acknowledge alert"
                >
                  <Check size={13} className="dash-banner-btn-icon" aria-hidden="true" />
                  <span className="dash-banner-btn-label">
                    {ackingAlertId === focusedAlert.id ? 'Acking…' : 'Acknowledge'}
                  </span>
                </button>
              )}

              {onNavigate && (
                <button
                  type="button"
                  className="dash-banner-open-btn"
                  onClick={handleOpenAlert}
                  aria-label="Open alert details"
                  title="Open alert details"
                >
                  <ExternalLink size={13} />
                  <span className="dash-banner-btn-label">Open</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="dash-globe-banner" role="status">
            <div className="dash-globe-banner-left">
              <span className="dash-banner-icon is-ok" aria-hidden="true">
                <CheckCircle2 size={15} />
              </span>
              <span className="dash-banner-text">
                {filteredAckAlertsCount > 0
                  ? `${filteredAckAlertsCount} acknowledged ${
                      filteredAckAlertsCount === 1 ? 'alert' : 'alerts'
                    } monitored`
                  : `All sites clear • ${siteFilteredPins.length} monitored ${
                      siteFilteredPins.length === 1 ? 'site' : 'sites'
                    } online`}
              </span>
            </div>
            {onNavigate && (
              <button
                type="button"
                className="dash-link-btn"
                onClick={() => onNavigate('/alerts')}
              >
                <span>Alerts Queue</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
        )}
      </section>
    );
  }
);

GlobeStage.displayName = 'GlobeStage';
