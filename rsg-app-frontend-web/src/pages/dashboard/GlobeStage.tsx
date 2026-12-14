import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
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
  latLngToCartesian,
  type DashboardAlertItem,
  type DashboardBranchOption,
  type DashboardFilters,
} from './dashboardTypes';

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
  alerts: DashboardAlertItem[];
  acknowledgedAlerts?: DashboardAlertItem[];
  activeEmployees?: any[];
  filters: DashboardFilters;
  onSelectBranch: (branch: DashboardBranchOption) => void;
  highlightedBranchId?: string | null;
  locateRequest?: GlobeLocateRequest | null;
  onClearHighlight?: () => void;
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

function getPinStatusWord(state: GlobePinState): 'Idle' | 'On duty' | 'Alert' {
  if (state === 'critical' || state === 'open' || state === 'acknowledged') return 'Alert';
  if (state === 'duty') return 'On duty';
  return 'Idle';
}

function hasValidCoords(b: DashboardBranchOption): boolean {
  if (b.lat === null || b.lat === undefined || b.lng === null || b.lng === undefined) {
    return false;
  }
  const lat = Number(b.lat);
  const lng = Number(b.lng);
  return !Number.isNaN(lat) && !Number.isNaN(lng);
}

function computeClientFit(branches: DashboardBranchOption[]): {
  lat: number;
  lng: number;
  spanRad: number;
} {
  if (branches.length === 1) {
    return { lat: Number(branches[0].lat), lng: Number(branches[0].lng), spanRad: 0.15 };
  }
  let sx = 0;
  let sy = 0;
  let sz = 0;
  const vecs: Array<[number, number, number]> = [];
  for (const b of branches) {
    const [x, y, z] = latLngToCartesian(Number(b.lat), Number(b.lng), 1);
    sx += x;
    sy += y;
    sz += z;
    vecs.push([x, y, z]);
  }
  const len = Math.hypot(sx, sy, sz) || 1;
  const cx = sx / len;
  const cy = sy / len;
  const cz = sz / len;

  const lat = (Math.asin(Math.max(-1, Math.min(1, cy))) * 180) / Math.PI;
  // Invert latLngToCartesian: x = -sin(phi)*cos(theta), z = sin(phi)*sin(theta)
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
    alerts,
    acknowledgedAlerts = [],
    activeEmployees = [],
    filters,
    onSelectBranch,
    highlightedBranchId,
    locateRequest,
    onClearHighlight,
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
    const [hoveredCluster, setHoveredCluster] = useState<{
      cluster: GlobeClusterItem;
      pos?: GlobeScreenPos;
    } | null>(null);
    const [clickedPinCard, setClickedPinCard] = useState<GlobePinItem | null>(null);
    const [cameraCommand, setCameraCommand] = useState<GlobeCameraCommand | null>(null);
    const [ackingAlertId, setAckingAlertId] = useState<string | null>(null);
    const [alertOverrideActive, setAlertOverrideActive] = useState(false);

    // Rotation pause / resume timers
    const [userIdlePaused, setUserIdlePaused] = useState(false);
    const [postClearHold, setPostClearHold] = useState(false);
    const idleTimerRef = useRef<number | null>(null);
    const resumeAfterClearTimerRef = useRef<number | null>(null);

    // Alert stepper & session new-alert tracking
    const [focusedAlertIndex, setFocusedAlertIndex] = useState(0);
    const seenAlertIdsRef = useRef<Set<string>>(new Set());
    const initialFocusDoneRef = useRef(false);
    const hadCriticalOpenRef = useRef(false);
    const prevFilterKeyRef = useRef<string>('');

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

    // Merge real + dev-simulated alerts, sorted most critical first
    const allOpenAlerts = useMemo(() => {
      const merged = import.meta.env.DEV ? [...simulatedAlerts, ...alerts] : alerts;
      return merged
        .slice()
        .sort((a, b) => {
          const rankDiff = getSeverityRank(b) - getSeverityRank(a);
          if (rankDiff !== 0) return rankDiff;
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
    }, [alerts, simulatedAlerts]);

    const hasCriticalOpen = useMemo(
      () => allOpenAlerts.some((a) => isCriticalAlert(a)),
      [allOpenAlerts]
    );

    const { isMuted, audioBlocked, toggleMute, unlockAudio } = useSosSiren(hasCriticalOpen);

    // Group active guards per branch (with avatars)
    const guardsByBranch = useMemo(() => {
      const map = new Map<
        string,
        Array<{ id: string; name: string; photo_url?: string | null }>
      >();
      for (const emp of activeEmployees) {
        const bId = emp?.shift?.branch?.id ?? emp?.shift?.branch_id;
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

    // Build pin items for ALL branches of ALL active clients (including dimming from filters + legend)
    const allPins: GlobePinItem[] = useMemo(() => {
      return branches.map((branch) => {
        const guardsList = guardsByBranch.get(branch.id) || [];
        const openList = openAlertsByBranch.get(branch.id) || [];
        const ackList = ackAlertsByBranch.get(branch.id) || [];

        let pinState: GlobePinState = 'idle';
        if (openList.some((a) => isCriticalAlert(a))) {
          pinState = 'critical';
        } else if (openList.length > 0) {
          pinState = 'open';
        } else if (ackList.length > 0) {
          pinState = 'acknowledged';
        } else if (guardsList.length > 0) {
          pinState = 'duty';
        }

        const cId = branch.client_id ?? branch.client?.id ?? null;
        const matchesSiteFilter = filters.branchId
          ? branch.id === filters.branchId
          : filters.clientId
          ? cId === filters.clientId
          : true;

        const matchesLegend =
          legendFilter === 'all'
            ? true
            : legendFilter === 'idle'
            ? pinState === 'idle'
            : legendFilter === 'duty'
            ? pinState === 'duty'
            : pinState === 'critical' || pinState === 'open' || pinState === 'acknowledged';

        return {
          branch,
          guardsOnDutyCount: guardsList.length,
          guardsOnDutyList: guardsList,
          openAlerts: openList,
          acknowledgedAlerts: ackList,
          pinState,
          dimmed: !(matchesSiteFilter && matchesLegend),
        };
      });
    }, [
      branches,
      guardsByBranch,
      openAlertsByBranch,
      ackAlertsByBranch,
      filters.branchId,
      filters.clientId,
      legendFilter,
    ]);

    const mappablePins = useMemo(
      () => allPins.filter((p) => hasValidCoords(p.branch)),
      [allPins]
    );

    const legendCounts = useMemo(() => {
      return {
        all: allPins.length,
        idle: allPins.filter((p) => p.pinState === 'idle').length,
        duty: allPins.filter((p) => p.pinState === 'duty').length,
        alerts: allPins.filter(
          (p) =>
            p.pinState === 'critical' ||
            p.pinState === 'open' ||
            p.pinState === 'acknowledged'
        ).length,
      };
    }, [allPins]);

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
        if (filters.branchId) {
          const targetPin = mappablePins.find((p) => p.branch.id === filters.branchId);
          if (targetPin) {
            issueCameraCommand({
              mode: 'branch',
              lat: Number(targetPin.branch.lat),
              lng: Number(targetPin.branch.lng),
            });
            if (openBranchCard) {
              setClickedPinCard(targetPin);
            }
          }
          return;
        }

        if (filters.clientId) {
          const clientPins = mappablePins.filter(
            (p) => (p.branch.client_id ?? p.branch.client?.id) === filters.clientId
          );
          if (clientPins.length > 0) {
            const fit = computeClientFit(clientPins.map((p) => p.branch));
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
          lat: 28,
          lng: -8,
        });
      },
      [filters.branchId, filters.clientId, mappablePins, issueCameraCommand]
    );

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
      prevFilterKeyRef.current = key;
      setAlertOverrideActive(false);

      if (!filters.clientId && !filters.branchId) {
        applyFilterCameraFocus(false);
        scheduleIdleResume();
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
          setAlertOverrideActive(false);
          applyFilterCameraFocus(Boolean(filters.branchId));
        }
        if (resumeAfterClearTimerRef.current !== null) {
          window.clearTimeout(resumeAfterClearTimerRef.current);
        }
        resumeAfterClearTimerRef.current = window.setTimeout(() => {
          setPostClearHold(false);
          resumeAfterClearTimerRef.current = null;
        }, 20_000);
      }
    }, [
      hasCriticalOpen,
      alertOverrideActive,
      applyFilterCameraFocus,
      filters.branchId,
    ]);

    useEffect(() => {
      return () => {
        if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
        if (resumeAfterClearTimerRef.current !== null) {
          window.clearTimeout(resumeAfterClearTimerRef.current);
        }
      };
    }, []);

    // New alert detection + first-load critical focus (never replays same alert on poll)
    useEffect(() => {
      if (branches.length === 0) return;

      if (!initialFocusDoneRef.current) {
        initialFocusDoneRef.current = true;
        for (const a of allOpenAlerts) {
          seenAlertIdsRef.current.add(a.id);
        }
        if (allOpenAlerts.length > 0) {
          setFocusedAlertIndex(0);
          const topAlert = allOpenAlerts[0];
          const bId = topAlert.branch_id || topAlert.branch?.id;
          const targetPin = mappablePins.find((p) => p.branch.id === bId);
          if (targetPin) {
            setAlertOverrideActive(true);
            issueCameraCommand({
              mode: 'branch',
              lat: Number(targetPin.branch.lat),
              lng: Number(targetPin.branch.lng),
            });
          }
        }
        return;
      }

      const newlyArrived = allOpenAlerts.filter((a) => !seenAlertIdsRef.current.has(a.id));
      if (newlyArrived.length > 0) {
        for (const a of newlyArrived) {
          seenAlertIdsRef.current.add(a.id);
        }
        const highestNew = newlyArrived[0];
        const idx = allOpenAlerts.findIndex((a) => a.id === highestNew.id);
        setFocusedAlertIndex(idx >= 0 ? idx : 0);
        const bId = highestNew.branch_id || highestNew.branch?.id;
        const targetPin = mappablePins.find((p) => p.branch.id === bId);
        if (targetPin) {
          setAlertOverrideActive(true);
          issueCameraCommand({
            mode: 'branch',
            lat: Number(targetPin.branch.lat),
            lng: Number(targetPin.branch.lng),
          });
        }
      }
    }, [allOpenAlerts, branches.length, mappablePins, issueCameraCommand]);

    // Locate button click from UrgentAlertsCard
    useEffect(() => {
      if (!locateRequest) return;
      const targetPin = mappablePins.find((p) => p.branch.id === locateRequest.branchId);
      if (targetPin) {
        setAlertOverrideActive(true);
        issueCameraCommand({
          mode: 'branch',
          lat: Number(targetPin.branch.lat),
          lng: Number(targetPin.branch.lng),
        });
        setClickedPinCard(targetPin);
      }
      const alertIdx = allOpenAlerts.findIndex(
        (a) => (a.branch_id || a.branch?.id) === locateRequest.branchId
      );
      if (alertIdx >= 0) {
        setFocusedAlertIndex(alertIdx);
      }
      scheduleIdleResume();
    }, [locateRequest, mappablePins, allOpenAlerts, issueCameraCommand, scheduleIdleResume]);

    // Sync clickedPinCard when live counts/alerts change
    useEffect(() => {
      if (!clickedPinCard) return;
      const fresh = allPins.find((p) => p.branch.id === clickedPinCard.branch.id);
      if (!fresh) {
        setClickedPinCard(null);
      } else if (fresh !== clickedPinCard) {
        setClickedPinCard(fresh);
      }
    }, [allPins, clickedPinCard]);

    const safeAlertIdx =
      allOpenAlerts.length > 0 ? Math.min(focusedAlertIndex, allOpenAlerts.length - 1) : 0;
    const focusedAlert = allOpenAlerts[safeAlertIdx] || null;

    const focusAlertAtIndex = (idx: number) => {
      setFocusedAlertIndex(idx);
      const target = allOpenAlerts[idx];
      const bId = target?.branch_id || target?.branch?.id;
      const targetPin = mappablePins.find((p) => p.branch.id === bId);
      if (targetPin) {
        setAlertOverrideActive(true);
        issueCameraCommand({
          mode: 'branch',
          lat: Number(targetPin.branch.lat),
          lng: Number(targetPin.branch.lng),
        });
      }
    };

    const handlePrevAlert = () => {
      if (allOpenAlerts.length <= 1) return;
      focusAlertAtIndex((safeAlertIdx - 1 + allOpenAlerts.length) % allOpenAlerts.length);
    };

    const handleNextAlert = () => {
      if (allOpenAlerts.length <= 1) return;
      focusAlertAtIndex((safeAlertIdx + 1) % allOpenAlerts.length);
    };

    const handleAcknowledge = async () => {
      if (!focusedAlert || ackingAlertId) return;
      unlockAudio();
      if (focusedAlert.id.startsWith('sim-')) {
        setSimulatedAlerts((prev) => prev.filter((a) => a.id !== focusedAlert.id));
        if (allOpenAlerts.length <= 1) {
          setAlertOverrideActive(false);
          applyFilterCameraFocus(Boolean(filters.branchId));
        }
        return;
      }
      if (!onAcknowledgeAlert) return;
      setAckingAlertId(focusedAlert.id);
      try {
        await onAcknowledgeAlert(focusedAlert);
        if (allOpenAlerts.length <= 1) {
          setAlertOverrideActive(false);
          applyFilterCameraFocus(Boolean(filters.branchId));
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
          // Zoom in on merged cluster so pins separate
          issueCameraCommand({
            mode: 'cluster',
            lat: cluster.lat,
            lng: cluster.lng,
          });
          return;
        }
        const pin = cluster.primaryPin;
        setClickedPinCard(pin);
        if (hasValidCoords(pin.branch)) {
          issueCameraCommand({
            mode: 'branch',
            lat: Number(pin.branch.lat),
            lng: Number(pin.branch.lng),
          });
        }
      },
      [unlockAudio, scheduleIdleResume, issueCameraCommand]
    );

    const handleResetView = () => {
      setClickedPinCard(null);
      setAlertOverrideActive(false);
      setLegendFilter('all');
      onClearHighlight?.();
      issueCameraCommand({
        mode: 'overview',
        lat: 28,
        lng: -8,
      });
      scheduleIdleResume();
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
      !branchListOpen;

    const activeSelectedBranchId =
      clickedPinCard?.branch.id || highlightedBranchId || filters.branchId || null;

    const liveMapPath = filters.branchId
      ? `/live-map?branch_id=${encodeURIComponent(filters.branchId)}`
      : '/live-map';

    const stageSummaryAria = `3D Operations Globe: ${branches.length} active client branches, ${legendCounts.duty} on duty, ${legendCounts.idle} idle, ${allOpenAlerts.length} open alerts.`;

    return (
      <section
        className="dash-card dash-globe-card dash-enter"
        style={{ '--stagger': 2 } as React.CSSProperties}
        aria-label={stageSummaryAria}
      >
        <div className="dash-panel-header">
          <div style={{ minWidth: 0 }}>
            <div className="dash-panel-title-row">
              <h2 className="dash-section-title">Live sites</h2>
              <span className="dash-chip-neutral dash-num">
                {branches.length} {branches.length === 1 ? 'site' : 'sites'}
              </span>
            </div>
            <p className="dash-section-sub">
              Global branch coverage, active guards &amp; incident telemetry
            </p>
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
              title="Reset globe camera to overview"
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

        {/* Legend Chips with Counts & Toggles */}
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

        {/* Accessible Keyboard & Screen Reader Branch List (includes missing-coord branches) */}
        {branchListOpen ? (
          <div className="dash-branch-a11y-list" role="region" aria-label="Branch status list">
            {allPins.length === 0 ? (
              <div className="dash-state-box">
                <p className="dash-state-text">No active client branches available.</p>
              </div>
            ) : (
              allPins.map((pin) => {
                const coordsOk = hasValidCoords(pin.branch);
                const statusWord = getPinStatusWord(pin.pinState);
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
                      setClickedPinCard(pin);
                      if (coordsOk) {
                        issueCameraCommand({
                          mode: 'branch',
                          lat: Number(pin.branch.lat),
                          lng: Number(pin.branch.lng),
                        });
                      }
                    }}
                  >
                    <div className="dash-branch-a11y-main">
                      <div className="dash-branch-a11y-title">
                        <span className={`dash-legend-dot ${dotClass}`} aria-hidden="true" />
                        <strong>{pin.branch.name}</strong>
                        {!coordsOk && <span className="badge badge-neutral">No location</span>}
                      </div>
                      <span>
                        {pin.branch.client?.name || 'Client'} &bull;{' '}
                        {pin.branch.address || 'No address listed'} &bull; {pin.guardsOnDutyCount}{' '}
                        on duty
                      </span>
                    </div>
                    <span
                      className={`badge ${
                        statusWord === 'Alert'
                          ? 'badge-danger'
                          : statusWord === 'On duty'
                          ? 'badge-success'
                          : 'badge-neutral'
                      }`}
                    >
                      {statusWord}
                    </span>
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
                  pins={mappablePins}
                  allBranches={branches}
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
                              dimmed: pin.dimmed,
                              lat: Number(pin.branch.lat),
                              lng: Number(pin.branch.lng),
                              worldPos: null as any,
                            },
                            pos,
                          }
                        : null
                    )
                  }
                  onSelectPin={(pin) => setClickedPinCard(pin)}
                />
              </Suspense>
            ) : (
              <WidgetErrorBoundary
                fallback={
                  <Suspense fallback={<StaticGlobeSpherePlaceholder />}>
                    <LazyFlatWorldMapFallback
                      pins={mappablePins}
                      allBranches={branches}
                      selectedBranchId={activeSelectedBranchId}
                      onHoverPin={() => {}}
                      onSelectPin={(pin) => setClickedPinCard(pin)}
                    />
                  </Suspense>
                }
              >
                <Suspense fallback={<StaticGlobeSpherePlaceholder />}>
                  <LazyGlobeCanvas3D
                    pins={mappablePins}
                    allActiveBranchesForArcs={branches}
                    ecoMode={ecoMode}
                    selectedBranchId={activeSelectedBranchId}
                    cameraCommand={cameraCommand}
                    autoRotateEnabled={autoRotateEnabled}
                    isStageVisible={isTabVisible && inViewport}
                    onHoverCluster={handleHoverCluster}
                    onClickCluster={handleClickCluster}
                    onUserInteract={handleUserInteract}
                    onWebGLUnavailable={() => setWebglUnavailable(true)}
                  />
                </Suspense>
              </WidgetErrorBoundary>
            )}

            {/* Hover Tooltip */}
            {hoveredCluster && !clickedPinCard && (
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
                    {getPinStatusWord(hoveredCluster.cluster.pinState)} &bull; Click to zoom
                  </span>
                ) : (
                  <span>
                    <strong>{hoveredCluster.cluster.primaryPin.branch.name}</strong>
                    {hoveredCluster.cluster.primaryPin.branch.client?.name
                      ? ` • ${hoveredCluster.cluster.primaryPin.branch.client.name}`
                      : ''}
                    {` • ${getPinStatusWord(hoveredCluster.cluster.pinState)}`}
                    {` • ${hoveredCluster.cluster.primaryPin.guardsOnDutyCount} on duty`}
                  </span>
                )}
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
                      <strong>{getPinStatusWord(clickedPinCard.pinState)}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="dash-float-close"
                    aria-label="Close branch card"
                    onClick={() => setClickedPinCard(null)}
                  >
                    <X size={14} />
                  </button>
                </div>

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
              {allOpenAlerts.length > 1 && (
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
                    {safeAlertIdx + 1} of {allOpenAlerts.length}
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
                {acknowledgedAlerts.length > 0
                  ? `${acknowledgedAlerts.length} acknowledged ${
                      acknowledgedAlerts.length === 1 ? 'alert' : 'alerts'
                    } monitored`
                  : `All sites clear • ${branches.length} monitored ${
                      branches.length === 1 ? 'site' : 'sites'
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
