import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Globe2,
  List,
  MapPin,
  QrCode,
  RefreshCw,
  RotateCcw,
  Users,
  X,
} from 'lucide-react';
import type { ClientBranchItem, ClientOpenExceptionItem } from '../../types';
import { usePageVisible } from './clockStore';
import { formatMapCoverageCount, getInitials } from './dashboardTypes';
import {
  computeGeoCenter,
  formatBranchStatusWords,
  formatRawCoord,
  getFinalPinColorName,
  parseStrictBranchCoords,
  type FinalPinColorName,
} from './globeDataUtils';
import type {
  GlobeCameraCommand,
  GlobeClusterItem,
  GlobePinItem,
  GlobePinState,
  GlobeScreenPos,
} from './GlobeCanvas3D';
import { StaticEarthFallback } from './StaticEarthFallback';
import { WidgetErrorBoundary } from './WidgetErrorBoundary';

const LazyGlobeCanvas3D = lazy(() => import('./GlobeCanvas3D'));

export type GlobeLegendFilter = 'all' | 'idle' | 'duty' | 'exceptions';
export type GlobeQualityChoice = 'auto' | 'high' | 'eco';

export interface GlobeStageProps {
  branches: ClientBranchItem[];
  exceptions: ClientOpenExceptionItem[];
  selectedBranch: ClientBranchItem | null;
  onSelectBranch: (branch: ClientBranchItem | null) => void;
  onDutyTotalCount?: number;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onNavigate?: (path: string) => void;
  onOpenNewRequest?: (branchId?: string) => void;
}

const QUALITY_STORAGE_KEY = 'rsg_client_globe_quality';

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

function getSeverityRank(ex: ClientOpenExceptionItem): number {
  const s = (ex.severity || '').toLowerCase();
  if (s === 'critical') return 4;
  if (s === 'high') return 3;
  if (s === 'medium') return 2;
  return 1;
}

function formatExceptionBannerText(ex: ClientOpenExceptionItem): string {
  const branchName = ex.branch_name || 'Assigned Site';
  const typeLabel = (ex.type || 'exception').replace(/_/g, ' ');
  const niceType = typeLabel.charAt(0).toUpperCase() + typeLabel.slice(1);
  return ex.message?.trim()
    ? `${niceType} at ${branchName} — ${ex.message.trim()}`
    : `${niceType} at ${branchName}`;
}

export const GlobeStage: React.FC<GlobeStageProps> = React.memo(
  ({
    branches,
    exceptions,
    selectedBranch,
    onSelectBranch,
    onDutyTotalCount,
    isLoading = false,
    error = null,
    onRetry,
    onNavigate,
  }) => {
    const isTabVisible = usePageVisible();
    const stageRef = useRef<HTMLDivElement | null>(null);
    const [inViewport, setInViewport] = useState(true);
    const [webglUnavailable, setWebglUnavailable] = useState(false);

    // Quality selector persisted in localStorage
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
    const [clickedPinBranchId, setClickedPinBranchId] = useState<string | null>(null);
    const [liveClusters, setLiveClusters] = useState<GlobeClusterItem[]>([]);
    const [cameraCommand, setCameraCommand] = useState<GlobeCameraCommand | null>(null);
    const [blinkingBranchId, setBlinkingBranchId] = useState<string | null>(null);
    const [focusedExceptionIndex, setFocusedExceptionIndex] = useState(0);

    // Rotation pause / resume timers
    const [userIdlePaused, setUserIdlePaused] = useState(false);
    const [postClearHold, setPostClearHold] = useState(false);
    const idleTimerRef = useRef<number | null>(null);
    const postClearTimerRef = useRef<number | null>(null);
    const blinkTimerRef = useRef<number | null>(null);

    const seenExceptionIdsRef = useRef<Set<string>>(new Set());
    const initialFocusDoneRef = useRef(false);
    const hadOpenExceptionsRef = useRef(false);
    const prevSelectedIdRef = useRef<string | null>(null);

    // Dev-only simulated exceptions (never calls backend)
    const [simulatedExceptions, setSimulatedExceptions] = useState<ClientOpenExceptionItem[]>([]);
    const [simMenuOpen, setSimMenuOpen] = useState(false);
    const [simBranchId, setSimBranchId] = useState<string>('');

    // IntersectionObserver to pause WebGL rendering when scrolled out of view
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

    // Cleanup timers on unmount
    useEffect(() => {
      return () => {
        if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
        if (postClearTimerRef.current !== null) window.clearTimeout(postClearTimerRef.current);
        if (blinkTimerRef.current !== null) window.clearTimeout(blinkTimerRef.current);
      };
    }, []);

    // Merge real + dev-simulated exceptions, sorted by severity then newest
    const allOpenExceptions = useMemo(() => {
      const merged = import.meta.env.DEV ? [...simulatedExceptions, ...exceptions] : exceptions;
      return merged.slice().sort((a, b) => {
        const rankDiff = getSeverityRank(b) - getSeverityRank(a);
        if (rankDiff !== 0) return rankDiff;
        const tb = new Date(b.created_at).getTime() || 0;
        const ta = new Date(a.created_at).getTime() || 0;
        return tb - ta;
      });
    }, [exceptions, simulatedExceptions]);

    const exceptionsByBranch = useMemo(() => {
      const map = new Map<string, ClientOpenExceptionItem[]>();
      for (const ex of allOpenExceptions) {
        if (!ex.branch_id) continue;
        const arr = map.get(ex.branch_id);
        if (arr) arr.push(ex);
        else map.set(ex.branch_id, [ex]);
      }
      return map;
    }, [allOpenExceptions]);

    // Build ONE pin per branch of THIS client
    const allPins = useMemo<GlobePinItem[]>(() => {
      return branches.map((branch) => {
        const guardsCount = Array.isArray(branch.on_duty_guards) ? branch.on_duty_guards.length : 0;
        const branchEx = exceptionsByBranch.get(branch.id) || [];

        const pinState: GlobePinState =
          branchEx.length > 0 ? 'alert' : guardsCount > 0 ? 'duty' : 'idle';

        const matchesLegend =
          legendFilter === 'all'
            ? true
            : legendFilter === 'idle'
            ? guardsCount === 0 && branchEx.length === 0
            : legendFilter === 'duty'
            ? guardsCount > 0
            : branchEx.length > 0;

        const isOtherBranchDimmed =
          Boolean(selectedBranch) && selectedBranch?.id !== branch.id;

        return {
          branch,
          guardsOnDutyCount: guardsCount,
          openExceptions: branchEx,
          pinState,
          dimmed: !matchesLegend || isOtherBranchDimmed,
        };
      });
    }, [branches, exceptionsByBranch, legendFilter, selectedBranch]);

    const mappablePins = useMemo(
      () => allPins.filter((p) => parseStrictBranchCoords(p.branch).valid),
      [allPins]
    );

    const overviewCenter = useMemo(() => {
      const coords: Array<{ lat: number; lng: number }> = [];
      for (const p of mappablePins) {
        const parsed = parseStrictBranchCoords(p.branch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          coords.push({ lat: parsed.lat, lng: parsed.lng });
        }
      }
      return computeGeoCenter(coords, { lat: 28, lng: -8 });
    }, [mappablePins]);

    const coverageCountLabel = useMemo(
      () => formatMapCoverageCount(mappablePins.length, allPins.length),
      [mappablePins.length, allPins.length]
    );

    // Non-exclusive legend counts
    const legendCounts = useMemo(
      () => ({
        all: allPins.length,
        idle: allPins.filter((p) => p.guardsOnDutyCount === 0 && p.openExceptions.length === 0).length,
        duty: allPins.filter((p) => p.guardsOnDutyCount > 0).length,
        exceptions: allPins.filter((p) => p.openExceptions.length > 0).length,
      }),
      [allPins]
    );

    // Must equal the Guards on duty now card
    const dutySummaryText = useMemo(() => {
      const guardsFromBranches = branches.reduce(
        (sum, b) => sum + (Array.isArray(b.on_duty_guards) ? b.on_duty_guards.length : 0),
        0
      );
      const totalGuards =
        selectedBranch
          ? Array.isArray(selectedBranch.on_duty_guards)
            ? selectedBranch.on_duty_guards.length
            : 0
          : onDutyTotalCount !== undefined
          ? onDutyTotalCount
          : guardsFromBranches;
      const activeBranchesWithGuards = (selectedBranch ? [selectedBranch] : branches).filter(
        (b) => Array.isArray(b.on_duty_guards) && b.on_duty_guards.length > 0
      ).length;
      return `${totalGuards} ${totalGuards === 1 ? 'guard' : 'guards'} on duty across ${activeBranchesWithGuards} ${
        activeBranchesWithGuards === 1 ? 'branch' : 'branches'
      }`;
    }, [branches, selectedBranch, onDutyTotalCount]);

    const issueCameraCommand = useCallback(
      (cmd: Omit<GlobeCameraCommand, 'seq'>) => {
        setCameraCommand((prev) => ({
          ...cmd,
          seq: (prev?.seq ?? 0) + 1,
        }));
      },
      []
    );

    const scheduleIdleResume = useCallback(() => {
      setUserIdlePaused(true);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        setUserIdlePaused(false);
        idleTimerRef.current = null;
      }, 15_000);
    }, []);

    const triggerSingleBlink = useCallback((branchId: string) => {
      setBlinkingBranchId(branchId);
      if (blinkTimerRef.current !== null) window.clearTimeout(blinkTimerRef.current);
      blinkTimerRef.current = window.setTimeout(() => {
        setBlinkingBranchId(null);
        blinkTimerRef.current = null;
      }, 1800);
    }, []);

    // Branch filter drives the globe camera & open card
    useEffect(() => {
      if (branches.length === 0) return;
      const nextId = selectedBranch?.id ?? null;
      const prevId = prevSelectedIdRef.current;
      if (nextId === prevId) return;
      prevSelectedIdRef.current = nextId;

      setExpandedCluster(null);
      if (nextId && selectedBranch) {
        setClickedPinBranchId(nextId);
        const parsed = parseStrictBranchCoords(selectedBranch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          issueCameraCommand({ mode: 'branch', lat: parsed.lat, lng: parsed.lng });
        }
      } else {
        setClickedPinBranchId(null);
        issueCameraCommand({
          mode: 'overview',
          lat: overviewCenter.lat,
          lng: overviewCenter.lng,
        });
        // Returning back to All from a selected branch resumes rotation after 15s
        if (prevId !== null) {
          scheduleIdleResume();
        }
      }
    }, [selectedBranch, branches.length, overviewCenter, issueCameraCommand, scheduleIdleResume]);

    // First load: focus branch with most exceptions once + record initial exception IDs.
    // Subsequent updates: fly to newly arrived open exception branch (1.5s) and blink its pin once.
    useEffect(() => {
      if (branches.length === 0) return;

      if (!initialFocusDoneRef.current) {
        initialFocusDoneRef.current = true;
        for (const ex of allOpenExceptions) {
          seenExceptionIdsRef.current.add(ex.id);
        }

        // Focus branch with the most exceptions once on initial load (when no branch is already selected)
        if (!selectedBranch && allOpenExceptions.length > 0) {
          let topPin: GlobePinItem | null = null;
          for (const pin of mappablePins) {
            if (pin.openExceptions.length === 0) continue;
            if (!topPin || pin.openExceptions.length > topPin.openExceptions.length) {
              topPin = pin;
            }
          }
          if (topPin) {
            const parsed = parseStrictBranchCoords(topPin.branch);
            if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
              issueCameraCommand({ mode: 'branch', lat: parsed.lat, lng: parsed.lng });
            }
          }
        }
        return;
      }

      const newlyArrived = allOpenExceptions.filter(
        (ex) => !seenExceptionIdsRef.current.has(ex.id)
      );
      if (newlyArrived.length > 0) {
        for (const ex of newlyArrived) {
          seenExceptionIdsRef.current.add(ex.id);
        }
        const highestNew = newlyArrived[0];
        const idx = allOpenExceptions.findIndex((e) => e.id === highestNew.id);
        if (idx >= 0) setFocusedExceptionIndex(idx);

        if (highestNew.branch_id) {
          const targetPin = mappablePins.find((p) => p.branch.id === highestNew.branch_id);
          if (targetPin) {
            const parsed = parseStrictBranchCoords(targetPin.branch);
            if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
              setExpandedCluster(null);
              issueCameraCommand({ mode: 'branch', lat: parsed.lat, lng: parsed.lng });
              triggerSingleBlink(targetPin.branch.id);
            }
          }
        }
      }
    }, [
      branches.length,
      allOpenExceptions,
      mappablePins,
      selectedBranch,
      issueCameraCommand,
      triggerSingleBlink,
    ]);

    // When all exceptions resolve, wait 20 seconds before resuming rotation
    useEffect(() => {
      const hasOpen = allOpenExceptions.length > 0;
      if (hasOpen) {
        hadOpenExceptionsRef.current = true;
        setPostClearHold(false);
        if (postClearTimerRef.current !== null) {
          window.clearTimeout(postClearTimerRef.current);
          postClearTimerRef.current = null;
        }
        return;
      }

      if (hadOpenExceptionsRef.current) {
        hadOpenExceptionsRef.current = false;
        setPostClearHold(true);
        if (postClearTimerRef.current !== null) window.clearTimeout(postClearTimerRef.current);
        postClearTimerRef.current = window.setTimeout(() => {
          setPostClearHold(false);
          postClearTimerRef.current = null;
        }, 20_000);
      }
    }, [allOpenExceptions.length]);

    const handleHoverCluster = useCallback(
      (cluster: GlobeClusterItem | null, pos?: GlobeScreenPos) => {
        setHoveredCluster(cluster ? { cluster, pos } : null);
      },
      []
    );

    const handleClickCluster = useCallback(
      (cluster: GlobeClusterItem) => {
        scheduleIdleResume();
        if (cluster.pins.length > 1) {
          setClickedPinBranchId(null);
          setExpandedCluster(cluster);
          issueCameraCommand({ mode: 'cluster', lat: cluster.lat, lng: cluster.lng });
          return;
        }
        const pin = cluster.primaryPin;
        setExpandedCluster(null);
        setClickedPinBranchId(pin.branch.id);
        onSelectBranch(pin.branch);
        const parsed = parseStrictBranchCoords(pin.branch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          issueCameraCommand({ mode: 'branch', lat: parsed.lat, lng: parsed.lng });
        }
      },
      [scheduleIdleResume, issueCameraCommand, onSelectBranch]
    );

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

    const handleResetView = () => {
      setClickedPinBranchId(null);
      setExpandedCluster(null);
      setLegendFilter('all');
      if (selectedBranch) {
        onSelectBranch(null);
      } else {
        issueCameraCommand({
          mode: 'overview',
          lat: overviewCenter.lat,
          lng: overviewCenter.lng,
        });
        scheduleIdleResume();
      }
    };

    const handleCloseFloatCard = () => {
      setClickedPinBranchId(null);
      if (selectedBranch) {
        onSelectBranch(null);
      }
    };

    const bannerExceptions = useMemo(() => {
      if (!selectedBranch) return allOpenExceptions;
      return allOpenExceptions.filter((ex) => ex.branch_id === selectedBranch.id);
    }, [allOpenExceptions, selectedBranch]);

    const safeExceptionIdx =
      bannerExceptions.length > 0
        ? Math.min(focusedExceptionIndex, bannerExceptions.length - 1)
        : 0;
    const focusedException = bannerExceptions[safeExceptionIdx] || null;

    const focusExceptionAt = (idx: number) => {
      setFocusedExceptionIndex(idx);
      const target = bannerExceptions[idx];
      if (!target?.branch_id) return;
      const pin = mappablePins.find((p) => p.branch.id === target.branch_id);
      if (pin) {
        const parsed = parseStrictBranchCoords(pin.branch);
        if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
          setExpandedCluster(null);
          issueCameraCommand({ mode: 'branch', lat: parsed.lat, lng: parsed.lng });
        }
      }
    };

    const handleSimulateException = () => {
      if (!import.meta.env.DEV || branches.length === 0) return;
      const targetBranch =
        branches.find((b) => b.id === (simBranchId || branches[0].id)) || branches[0];
      const simEx: ClientOpenExceptionItem = {
        id: `sim-ex-${Date.now()}`,
        branch_id: targetBranch.id,
        branch_name: targetBranch.name,
        type: 'missed_patrol',
        severity: 'high',
        status: 'open',
        message: 'Simulated missed checkpoint patrol (dev test)',
        created_at: new Date().toISOString(),
      };
      setSimulatedExceptions((prev) => [simEx, ...prev]);
      setSimMenuOpen(false);
    };

    const activeFloatPin = useMemo(() => {
      const targetId = clickedPinBranchId || selectedBranch?.id || null;
      if (!targetId) return null;
      return allPins.find((p) => p.branch.id === targetId) ?? null;
    }, [clickedPinBranchId, selectedBranch?.id, allPins]);

    const autoRotateEnabled =
      !ecoMode &&
      !userIdlePaused &&
      !postClearHold &&
      !selectedBranch &&
      !clickedPinBranchId &&
      !expandedCluster &&
      !branchListOpen;

    // Dev-only diagnostic rows
    const devCheckRows = useMemo(() => {
      if (!import.meta.env.DEV) return [];
      const clusterSizeByBranchId = new Map<string, number>();
      for (const c of liveClusters) {
        for (const p of c.pins) {
          clusterSizeByBranchId.set(p.branch.id, c.pins.length);
        }
      }

      return allPins.map((pin) => {
        const parsed = parseStrictBranchCoords(pin.branch);
        const finalColor: FinalPinColorName = getFinalPinColorName(
          pin.openExceptions.length,
          pin.guardsOnDutyCount
        );
        let drawState = 'Drawn';
        let isDrawn = true;

        if (!parsed.valid) {
          isDrawn = false;
          drawState = parsed.reason || 'Invalid coordinates';
        } else if (webglUnavailable) {
          drawState = 'Drawn (2D SVG fallback)';
        } else {
          const clusterSize = clusterSizeByBranchId.get(pin.branch.id);
          if (clusterSize && clusterSize > 1) {
            drawState = `Drawn (cluster of ${clusterSize})`;
          } else if (clusterSize === 1) {
            drawState = 'Drawn';
          } else if (liveClusters.length > 0) {
            drawState = 'Drawn (far hemisphere — rotate to view)';
          }
        }

        return {
          id: pin.branch.id,
          name: pin.branch.name,
          latText: formatRawCoord(pin.branch.lat, parsed.lat),
          lngText: formatRawCoord(pin.branch.lng, parsed.lng),
          guardsCount: pin.guardsOnDutyCount,
          exceptionsCount: pin.openExceptions.length,
          pinColor: isDrawn ? finalColor : ('—' as FinalPinColorName | '—'),
          drawState,
          isDrawn,
        };
      });
    }, [allPins, liveClusters, webglUnavailable]);

    const stageAriaSummary = `Live Sites 3D Globe: ${coverageCountLabel}, ${legendCounts.duty} on duty, ${legendCounts.idle} idle, ${legendCounts.exceptions} with open exceptions.`;

    return (
      <section
        className="cp-card cp-globe-card cp-enter"
        style={{ '--stagger': 2 } as React.CSSProperties}
        aria-label={stageAriaSummary}
      >
        {/* Header */}
        <div className="cp-panel-header cp-globe-header">
          <div className="cp-panel-heading-min">
            <div className="cp-panel-title-row">
              <h2 className="cp-section-title">Live sites</h2>
              <span
                className="cp-live-chip"
                title="Live only — reflects current site status regardless of time range"
              >
                <span className="cp-dot-wrap" aria-hidden="true">
                  <span className="cp-dot-ping" style={{ backgroundColor: 'var(--color-success)' }} />
                  <span className="cp-dot-core" style={{ backgroundColor: 'var(--color-success)' }} />
                </span>
                <span>Live only</span>
              </span>
              {!isLoading && !error && (
                <span
                  className={`cp-chip-neutral cp-num${
                    mappablePins.length < allPins.length ? ' is-warn' : ''
                  }`}
                >
                  {coverageCountLabel}
                </span>
              )}
            </div>
            <p className="cp-section-sub cp-num">{dutySummaryText}</p>
          </div>

          <div className="cp-globe-head-actions">
            <label className="cp-quality-wrap" title="Globe rendering quality">
              <span className="cp-quality-lbl">Quality:</span>
              <select
                className="cp-quality-select"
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
              className="cp-link-btn"
              onClick={handleResetView}
              title="Reset globe camera to overview"
            >
              <RotateCcw size={13} />
              <span>Reset view</span>
            </button>

            <button
              type="button"
              className={`cp-link-btn${branchListOpen ? ' is-active-pill' : ''}`}
              aria-expanded={branchListOpen}
              onClick={() => setBranchListOpen((v) => !v)}
            >
              <List size={13} />
              <span>Branch list</span>
            </button>

            {import.meta.env.DEV && (
              <button
                type="button"
                className={`cp-link-btn${dataCheckOpen ? ' is-active-pill' : ''}`}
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
                className="cp-link-btn"
                onClick={() => setSimMenuOpen((v) => !v)}
              >
                <AlertTriangle size={13} />
                <span>Simulate exception</span>
              </button>
            )}

            {onNavigate && (
              <button
                type="button"
                className="cp-link-btn"
                onClick={() => onNavigate('/branches')}
              >
                <span>View details</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Selected Branch Filter Bar */}
        {selectedBranch && (
          <div className="cp-globe-filter-bar" role="status">
            <span className="cp-globe-filter-chip cp-num">
              Showing: <strong>{selectedBranch.name}</strong>, 1 of {allPins.length}{' '}
              {allPins.length === 1 ? 'branch' : 'branches'}
            </span>
            <button
              type="button"
              className="cp-show-all-btn"
              onClick={() => onSelectBranch(null)}
            >
              Show all
            </button>
          </div>
        )}

        {/* Legend Chips (overlapping counts) */}
        <div className="cp-globe-toolbar">
          <div className="cp-legend-toggles" role="group" aria-label="Filter globe pins by status">
            <button
              type="button"
              aria-pressed={legendFilter === 'all'}
              className={`cp-legend-chip${legendFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setLegendFilter('all')}
            >
              <Globe2 size={12} />
              <span className="cp-num">All ({legendCounts.all})</span>
            </button>
            <button
              type="button"
              aria-pressed={legendFilter === 'idle'}
              className={`cp-legend-chip${legendFilter === 'idle' ? ' is-active' : ''}`}
              onClick={() => setLegendFilter((f) => (f === 'idle' ? 'all' : 'idle'))}
            >
              <span className="cp-legend-dot is-idle" aria-hidden="true" />
              <span className="cp-num">Idle ({legendCounts.idle})</span>
            </button>
            <button
              type="button"
              aria-pressed={legendFilter === 'duty'}
              className={`cp-legend-chip${legendFilter === 'duty' ? ' is-active' : ''}`}
              onClick={() => setLegendFilter((f) => (f === 'duty' ? 'all' : 'duty'))}
            >
              <span className="cp-legend-dot is-duty" aria-hidden="true" />
              <span className="cp-num">On duty ({legendCounts.duty})</span>
            </button>
            <button
              type="button"
              aria-pressed={legendFilter === 'exceptions'}
              className={`cp-legend-chip${legendFilter === 'exceptions' ? ' is-active' : ''}`}
              onClick={() => setLegendFilter((f) => (f === 'exceptions' ? 'all' : 'exceptions'))}
            >
              <span className="cp-legend-dot is-alert" aria-hidden="true" />
              <span className="cp-num">Exception ({legendCounts.exceptions})</span>
            </button>
            <span className="cp-legend-note">A branch can be in both</span>
          </div>
        </div>

        {/* Dev-Only Simulate Exception Bar */}
        {import.meta.env.DEV && simMenuOpen && branches.length > 0 && (
          <div className="cp-dev-sim-bar">
            <select
              className="cp-select"
              aria-label="Choose branch for simulated exception"
              value={simBranchId || branches[0].id}
              onChange={(e) => setSimBranchId(e.target.value)}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="cp-dev-sim-btn"
              onClick={handleSimulateException}
            >
              Trigger Dev Exception
            </button>
            {simulatedExceptions.length > 0 && (
              <button
                type="button"
                className="cp-link-btn"
                onClick={() => setSimulatedExceptions([])}
              >
                Clear simulated
              </button>
            )}
          </div>
        )}

        {/* Dev-Only Data Check Panel */}
        {import.meta.env.DEV && dataCheckOpen && (
          <div
            className="cp-dev-check-panel"
            role="region"
            aria-label="Development branch data check"
          >
            <div className="cp-dev-check-head">
              <span className="cp-micro-label cp-num">
                DEV DATA CHECK &bull; {devCheckRows.length} loaded &bull; {mappablePins.length}{' '}
                plotted
              </span>
              <button
                type="button"
                className="cp-float-close"
                aria-label="Close data check panel"
                onClick={() => setDataCheckOpen(false)}
              >
                <X size={13} />
              </button>
            </div>
            <div className="cp-dev-check-table-wrap">
              <table className="cp-dev-check-table">
                <thead>
                  <tr>
                    <th>Branch</th>
                    <th>Lat</th>
                    <th>Lng</th>
                    <th>Guards</th>
                    <th>Exceptions</th>
                    <th>Pin color</th>
                    <th>Status / Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {devCheckRows.length === 0 ? (
                    <tr>
                      <td colSpan={7}>No branches loaded.</td>
                    </tr>
                  ) : (
                    devCheckRows.map((row) => (
                      <tr key={row.id} className={row.isDrawn ? undefined : 'is-not-drawn'}>
                        <td>{row.name}</td>
                        <td className="cp-num">{row.latText}</td>
                        <td className="cp-num">{row.lngText}</td>
                        <td className="cp-num">{row.guardsCount}</td>
                        <td className="cp-num">{row.exceptionsCount}</td>
                        <td>
                          {row.pinColor !== '—' ? (
                            <span className="cp-dev-color-cell">
                              <span
                                className={`cp-legend-dot ${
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

        {/* Stage Body: Accessible Branch List OR 3D Globe / Static Fallback */}
        {branchListOpen ? (
          <div className="cp-branch-a11y-list" role="region" aria-label="Branch status list">
            {allPins.length === 0 ? (
              <div className="cp-state-box">
                <p className="cp-state-text">No branches assigned to this client account.</p>
              </div>
            ) : (
              allPins.map((pin) => {
                const parsed = parseStrictBranchCoords(pin.branch);
                const coordsOk = parsed.valid && parsed.lat !== null && parsed.lng !== null;
                const dotClass =
                  pin.pinState === 'alert'
                    ? 'is-alert'
                    : pin.pinState === 'duty'
                    ? 'is-duty'
                    : 'is-idle';

                return (
                  <button
                    key={pin.branch.id}
                    type="button"
                    className={`cp-branch-a11y-row${pin.dimmed ? ' is-dimmed' : ''}`}
                    onClick={() => {
                      setBranchListOpen(false);
                      setExpandedCluster(null);
                      setClickedPinBranchId(pin.branch.id);
                      onSelectBranch(pin.branch);
                      if (coordsOk && parsed.lat !== null && parsed.lng !== null) {
                        issueCameraCommand({ mode: 'branch', lat: parsed.lat, lng: parsed.lng });
                      }
                    }}
                  >
                    <div className="cp-branch-a11y-main">
                      <div className="cp-branch-a11y-title">
                        <span className={`cp-legend-dot ${dotClass}`} aria-hidden="true" />
                        <strong>{pin.branch.name}</strong>
                        {!coordsOk && (
                          <span
                            className="cp-no-loc-badge"
                            title={parsed.reason || 'Missing or invalid coordinates'}
                          >
                            <AlertTriangle size={11} aria-hidden="true" />
                            <span>No location</span>
                          </span>
                        )}
                      </div>
                      <span>
                        {formatBranchStatusWords(pin.guardsOnDutyCount, pin.openExceptions.length)}
                      </span>
                    </div>
                    <div className="cp-branch-a11y-badges">
                      {pin.guardsOnDutyCount > 0 && (
                        <span className="badge badge-success cp-num">
                          On duty ({pin.guardsOnDutyCount})
                        </span>
                      )}
                      {pin.openExceptions.length > 0 && (
                        <span className="badge badge-danger cp-num">
                          Exception ({pin.openExceptions.length})
                        </span>
                      )}
                      {pin.guardsOnDutyCount === 0 && pin.openExceptions.length === 0 && (
                        <span className="badge badge-info">Idle</span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : error ? (
          <div className="cp-state-box" role="alert">
            <p className="cp-state-text" title={error}>
              {error}
            </p>
            {onRetry && (
              <button type="button" className="cp-retry-btn" onClick={onRetry}>
                <RefreshCw size={13} />
                <span>Retry</span>
              </button>
            )}
          </div>
        ) : isLoading && branches.length === 0 ? (
          <div ref={stageRef} className="cp-globe-stage" aria-label="Loading live sites globe">
            <div className="cp-globe-skel">
              <div className="cp-skel cp-globe-skel-orb" />
              <div className="cp-skel" style={{ width: '160px', height: '12px' }} />
            </div>
          </div>
        ) : branches.length === 0 ? (
          <div ref={stageRef} className="cp-globe-stage">
            <div className="cp-state-box">
              <div className="cp-empty-icon">
                <Globe2 size={18} />
              </div>
              <p className="cp-state-text">No branches assigned to this client account yet.</p>
            </div>
          </div>
        ) : (
          <div ref={stageRef} className="cp-globe-stage">
            {webglUnavailable ? (
              <StaticEarthFallback
                interactive
                pins={mappablePins}
                selectedBranchId={selectedBranch?.id ?? clickedPinBranchId}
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
                            totalOpenExceptions: pin.openExceptions.length,
                            dimmed: pin.dimmed,
                            lat: parseStrictBranchCoords(pin.branch).lat ?? 0,
                            lng: parseStrictBranchCoords(pin.branch).lng ?? 0,
                          },
                          pos,
                        }
                      : null
                  )
                }
                onSelectPin={(pin) => {
                  setExpandedCluster(null);
                  setClickedPinBranchId(pin.branch.id);
                  onSelectBranch(pin.branch);
                }}
              />
            ) : (
              <WidgetErrorBoundary
                fallback={
                  <StaticEarthFallback
                    interactive
                    pins={mappablePins}
                    selectedBranchId={selectedBranch?.id ?? clickedPinBranchId}
                    onSelectPin={(pin) => {
                      setExpandedCluster(null);
                      setClickedPinBranchId(pin.branch.id);
                      onSelectBranch(pin.branch);
                    }}
                  />
                }
              >
                <Suspense fallback={<StaticEarthFallback />}>
                  <LazyGlobeCanvas3D
                    pins={mappablePins}
                    branchesForArcs={branches}
                    initialCenter={overviewCenter}
                    ecoMode={ecoMode}
                    selectedBranchId={selectedBranch?.id ?? clickedPinBranchId}
                    blinkingBranchId={blinkingBranchId}
                    cameraCommand={cameraCommand}
                    autoRotateEnabled={autoRotateEnabled}
                    isStageVisible={isTabVisible && inViewport}
                    onHoverCluster={handleHoverCluster}
                    onClickCluster={handleClickCluster}
                    onClustersChange={handleClustersChange}
                    onUserInteract={scheduleIdleResume}
                    onWebGLUnavailable={() => setWebglUnavailable(true)}
                  />
                </Suspense>
              </WidgetErrorBoundary>
            )}

            {/* Hover Tooltip */}
            {hoveredCluster && !activeFloatPin && !expandedCluster && (
              <div
                className="cp-globe-pin-chip"
                style={
                  hoveredCluster.pos
                    ? {
                        left: `${Math.min(Math.max(hoveredCluster.pos.x, 90), 360)}px`,
                        top: `${Math.max(hoveredCluster.pos.y - 36, 6)}px`,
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
                      hoveredCluster.cluster.pinState === 'alert'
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
                      hoveredCluster.cluster.totalOpenExceptions
                    )}{' '}
                    &bull; Click to expand
                  </span>
                ) : (
                  <span>
                    <strong>{hoveredCluster.cluster.primaryPin.branch.name}</strong>
                    {` • ${formatBranchStatusWords(
                      hoveredCluster.cluster.primaryPin.guardsOnDutyCount,
                      hoveredCluster.cluster.primaryPin.openExceptions.length
                    )}`}
                  </span>
                )}
              </div>
            )}

            {/* Merged Cluster Expansion Card */}
            {expandedCluster && !activeFloatPin && (
              <div
                className="cp-globe-float-card"
                role="dialog"
                aria-label={`${expandedCluster.pins.length} nearby branches`}
              >
                <div className="cp-float-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="cp-float-title">
                      {expandedCluster.pins.length} branches in this area
                    </div>
                    <div className="cp-float-sub">
                      Select a branch or zoom in to separate pins
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cp-float-close"
                    aria-label="Close cluster list"
                    onClick={() => setExpandedCluster(null)}
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="cp-cluster-expand-list">
                  {expandedCluster.pins.map((pin) => {
                    const dotClass =
                      pin.pinState === 'alert'
                        ? 'is-alert'
                        : pin.pinState === 'duty'
                        ? 'is-duty'
                        : 'is-idle';
                    return (
                      <button
                        key={pin.branch.id}
                        type="button"
                        className="cp-cluster-expand-item"
                        onClick={() => {
                          setExpandedCluster(null);
                          setClickedPinBranchId(pin.branch.id);
                          onSelectBranch(pin.branch);
                          const parsed = parseStrictBranchCoords(pin.branch);
                          if (parsed.valid && parsed.lat !== null && parsed.lng !== null) {
                            issueCameraCommand({
                              mode: 'branch',
                              lat: parsed.lat,
                              lng: parsed.lng,
                            });
                          }
                        }}
                      >
                        <span className={`cp-legend-dot ${dotClass}`} aria-hidden="true" />
                        <span className="cp-cluster-expand-text">
                          <strong>{pin.branch.name}</strong>
                          <span>
                            {formatBranchStatusWords(
                              pin.guardsOnDutyCount,
                              pin.openExceptions.length
                            )}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Click / Selected Branch Floating Glass Card */}
            {activeFloatPin && (
              <div
                className="cp-globe-float-card"
                role="dialog"
                aria-label={`Branch details for ${activeFloatPin.branch.name}`}
              >
                <div className="cp-float-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="cp-float-title cp-ellipsis" title={activeFloatPin.branch.name}>
                      {activeFloatPin.branch.name}
                    </div>
                    <div className="cp-float-sub">
                      {formatBranchStatusWords(
                        activeFloatPin.guardsOnDutyCount,
                        activeFloatPin.openExceptions.length
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="cp-float-close"
                    onClick={handleCloseFloatCard}
                    aria-label="Close branch card"
                  >
                    <X size={14} />
                  </button>
                </div>

                {!parseStrictBranchCoords(activeFloatPin.branch).valid && (
                  <div className="cp-no-loc-badge">
                    <AlertTriangle size={12} aria-hidden="true" />
                    <span>
                      No location ({parseStrictBranchCoords(activeFloatPin.branch).reason})
                    </span>
                  </div>
                )}

                {activeFloatPin.branch.address && (
                  <div className="cp-float-addr" title={activeFloatPin.branch.address}>
                    {activeFloatPin.branch.address}
                  </div>
                )}

                <div className="cp-float-metrics">
                  <span className="cp-chip-neutral cp-num">
                    <Users size={11} />
                    {activeFloatPin.guardsOnDutyCount} guards on duty
                  </span>
                  <span
                    className={`cp-chip-neutral cp-num${
                      activeFloatPin.openExceptions.length > 0 ? ' is-red' : ''
                    }`}
                  >
                    <AlertTriangle size={11} />
                    {activeFloatPin.openExceptions.length} open{' '}
                    {activeFloatPin.openExceptions.length === 1 ? 'exception' : 'exceptions'}
                  </span>
                </div>

                {/* Guards on duty — initials only (no phone, pay, or ID) */}
                {activeFloatPin.branch.on_duty_guards?.length > 0 && (
                  <div className="cp-float-guards">
                    {activeFloatPin.branch.on_duty_guards.slice(0, 5).map((g, idx) => {
                      const initials = getInitials(g.name, 'SO');
                      return (
                        <span
                          key={`${g.name}-${idx}`}
                          className="cp-float-guard-chip"
                          title={`On duty (${g.shift})`}
                        >
                          <span className="cp-float-guard-init">{initials}</span>
                          <span className="cp-float-guard-name">{initials}</span>
                        </span>
                      );
                    })}
                    {activeFloatPin.branch.on_duty_guards.length > 5 && (
                      <span className="cp-chip-neutral cp-num">
                        +{activeFloatPin.branch.on_duty_guards.length - 5}
                      </span>
                    )}
                  </div>
                )}

                <div className="cp-float-actions">
                  <button
                    type="button"
                    className="cp-banner-open-btn"
                    onClick={() =>
                      onNavigate?.(
                        `/attendance?branch_id=${encodeURIComponent(activeFloatPin.branch.id)}`
                      )
                    }
                  >
                    <CalendarCheck size={12} />
                    <span>View attendance</span>
                  </button>
                  <button
                    type="button"
                    className="cp-banner-open-btn is-accent"
                    onClick={() =>
                      onNavigate?.(
                        `/patrols?branch_id=${encodeURIComponent(activeFloatPin.branch.id)}`
                      )
                    }
                  >
                    <QrCode size={12} />
                    <span>View patrols</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Bottom Exception Stepper Banner */}
        {focusedException ? (
          <div className="cp-globe-banner is-alert" role="region" aria-label="Focused open exception">
            <div className="cp-globe-banner-left">
              <span className="cp-banner-icon" aria-hidden="true">
                <AlertTriangle size={15} />
              </span>
              <span
                className="cp-banner-text"
                title={formatExceptionBannerText(focusedException)}
              >
                {formatExceptionBannerText(focusedException)}
              </span>
            </div>

            <div className="cp-banner-actions">
              {bannerExceptions.length > 1 && (
                <div className="cp-alert-stepper" aria-label="Exception navigation">
                  <button
                    type="button"
                    className="cp-step-btn"
                    aria-label="Previous exception"
                    onClick={() =>
                      focusExceptionAt(
                        (safeExceptionIdx - 1 + bannerExceptions.length) % bannerExceptions.length
                      )
                    }
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span className="cp-step-label cp-num">
                    {safeExceptionIdx + 1} of {bannerExceptions.length}
                  </span>
                  <button
                    type="button"
                    className="cp-step-btn"
                    aria-label="Next exception"
                    onClick={() =>
                      focusExceptionAt((safeExceptionIdx + 1) % bannerExceptions.length)
                    }
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              )}

              {onNavigate && (
                <button
                  type="button"
                  className="cp-banner-open-btn"
                  onClick={() =>
                    onNavigate(
                      focusedException.branch_id
                        ? `/attendance?branch_id=${encodeURIComponent(focusedException.branch_id)}`
                        : '/attendance'
                    )
                  }
                >
                  <span>View</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="cp-globe-banner" role="status">
            <div className="cp-globe-banner-left">
              <span className="cp-banner-icon is-ok" aria-hidden="true">
                <CheckCircle2 size={15} />
              </span>
              <span className="cp-banner-text">
                All sites clear &bull; {allPins.length} monitored{' '}
                {allPins.length === 1 ? 'branch' : 'branches'} online
              </span>
            </div>
            {onNavigate && (
              <button
                type="button"
                className="cp-link-btn"
                onClick={() => onNavigate('/branches')}
              >
                <span>Sites</span>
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
