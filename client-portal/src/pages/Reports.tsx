import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { ApiClientError, clientApi } from '../api/client';
import type {
  ClientBranchItem,
  DailyReportResponse,
  MonthlyReportResponse,
  ReportIncidentItem,
  ReportPeriodType,
  WeeklyReportResponse,
} from '../types';
import { usePageVisible } from './dashboard/clockStore';
import {
  addDaysPlain,
  addMonthsPlain,
  buildFriendlyExportFilename,
  buildReportsHash,
  formatDayShort,
  formatHhmm,
  formatShortMonthLabel,
  formatWeekBreadcrumbLabel,
  formatWeekRangeLabel,
  getMinAllowedMonday,
  getMondayOfWeek,
  getTodayInTimezone,
  getTwentyFourMonthsAgoDate,
  getTwentyFourMonthsAgoMonth,
  isValidPlainDate,
  isValidPlainMonth,
  loadStoredReportPrefs,
  normalizeDailyReport,
  normalizeMonthlyReport,
  normalizeWeeklyReport,
  parseReportsHash,
  resolveBranchName,
  saveStoredReportPrefs,
  switchPeriodNearest,
  validatePeriodRange,
} from './reports/reportUtils';
import {
  ReportEmptyState,
  ReportErrorState,
  ReportLightbox,
  ReportLoadingSkeleton,
  type LightboxImageItem,
} from './reports/ReportShared';
import { DailyReportView } from './reports/DailyReportView';
import { WeeklyReportView } from './reports/WeeklyReportView';
import { MonthlyReportView } from './reports/MonthlyReportView';
import './dashboard/dashboard.css';
import './reports/reports.css';

interface ToastState {
  kind: 'success' | 'error';
  message: string;
  retryAction?: () => void;
}

function triggerBlobSave(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

function isReportEmpty(
  view: ReportPeriodType,
  report: DailyReportResponse | WeeklyReportResponse | MonthlyReportResponse | null | undefined
): boolean {
  if (!report) return false;
  const s = report.summary;
  if (!s) return true;
  const hasCore =
    (s.shifts_planned ?? 0) > 0 ||
    (s.shifts_delivered ?? 0) > 0 ||
    (s.hours_on_site ?? 0) > 0 ||
    (s.guards_on_duty ?? 0) > 0 ||
    (s.log_entries ?? 0) > 0 ||
    (s.incidents ?? 0) > 0;
  if (hasCore) return false;
  if (view === 'daily') {
    const d = report as DailyReportResponse;
    return (
      (d.working_time?.length ?? 0) === 0 &&
      (d.security_log?.entries?.length ?? 0) === 0 &&
      (d.incidents?.length ?? 0) === 0
    );
  }
  return true;
}

function writeHashSafely(view: ReportPeriodType, period: string, branchId: string): void {
  try {
    const nextHash = buildReportsHash(view, period, branchId);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  } catch {
    // Ignore history/location write failures
  }
}

export const Reports: React.FC = () => {
  const isTabVisible = usePageVisible();

  // Load client branches for branch selector and timezone lookup
  const branchesQuery = useQuery({
    queryKey: ['clientBranches'],
    queryFn: () => clientApi.getBranches(),
    staleTime: 60_000,
  });
  const branches: ClientBranchItem[] = Array.isArray(branchesQuery.data) ? branchesQuery.data : [];

  // Initialize view, period, and branch safely from URL hash -> localStorage/memory -> defaults (Daily, today)
  const initialRef = useRef<{ view: ReportPeriodType; period: string; branchId: string } | null>(null);
  if (!initialRef.current) {
    const rawHash = typeof window !== 'undefined' ? window.location.hash : '';
    const hasNonEmptyHash = Boolean(rawHash && rawHash.replace(/^#/, '').trim());
    const parsed = parseReportsHash(rawHash);
    const stored = loadStoredReportPrefs();
    const todayDefault = getTodayInTimezone('Europe/London');

    // If a non-empty hash has an invalid/unknown view or period, fall back cleanly to Daily + today
    const initView: ReportPeriodType =
      parsed.view && parsed.period
        ? parsed.view
        : hasNonEmptyHash
        ? 'daily'
        : stored.view || 'daily';

    const initBranch =
      parsed.branchId !== undefined
        ? parsed.branchId
        : hasNonEmptyHash
        ? ''
        : stored.branchId || '';

    let initPeriod = parsed.view && parsed.period ? parsed.period : '';
    if (!initPeriod) {
      initPeriod =
        initView === 'daily'
          ? todayDefault
          : initView === 'weekly'
          ? getMondayOfWeek(todayDefault)
          : todayDefault.slice(0, 7);
    }

    initialRef.current = {
      view: initView,
      period: initPeriod,
      branchId: initBranch,
    };
  }

  const [view, setView] = useState<ReportPeriodType>(initialRef.current.view);
  const [period, setPeriod] = useState<string>(initialRef.current.period);
  const [branchId, setBranchId] = useState<string>(initialRef.current.branchId);

  // User-initiated state & hash update (never triggered on mount or hashchange -> prevents loops)
  const updateUserSelection = useCallback(
    (nextView: ReportPeriodType, nextPeriod: string, nextBranchId: string) => {
      setView(nextView);
      setPeriod(nextPeriod);
      setBranchId(nextBranchId);
      saveStoredReportPrefs(nextView, nextBranchId);
      writeHashSafely(nextView, nextPeriod, nextBranchId);
    },
    []
  );

  // Reset unknown branchId once branches finish loading
  useEffect(() => {
    if (branchesQuery.isSuccess && branchId && !branches.some((b) => b.id === branchId)) {
      setBranchId('');
    }
  }, [branchesQuery.isSuccess, branchId, branches]);

  // Listen for browser Back/Forward hash navigation without writing back to window.location.hash
  useEffect(() => {
    const onHashChange = () => {
      const raw = window.location.hash;
      const parsed = parseReportsHash(raw);
      const fallbackToday = getTodayInTimezone('Europe/London');

      if (parsed.view && parsed.period) {
        setView(parsed.view);
        setPeriod(parsed.period);
        setBranchId(parsed.branchId ?? '');
      } else {
        setView('daily');
        setPeriod(fallbackToday);
        setBranchId(parsed.branchId ?? '');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const activeTimezone = useMemo(() => {
    if (branchId) {
      return branches.find((b) => b.id === branchId)?.timezone || 'Europe/London';
    }
    if (branches.length === 1) {
      return branches[0].timezone || 'Europe/London';
    }
    return 'Europe/London';
  }, [branchId, branches]);

  const todayStr = getTodayInTimezone(activeTimezone);
  const currentMonday = getMondayOfWeek(todayStr);
  const currentMonth = todayStr.slice(0, 7);
  const minDate = getTwentyFourMonthsAgoDate(todayStr);
  const minMonday = getMinAllowedMonday(todayStr);
  const minMonth = getTwentyFourMonthsAgoMonth(currentMonth);

  const rangeCheck = useMemo(
    () => validatePeriodRange(view, period, todayStr),
    [view, period, todayStr]
  );

  // Queries for Daily, Weekly, Monthly
  const dailyQuery = useQuery({
    queryKey: ['clientReport', 'daily', period, branchId],
    queryFn: () =>
      clientApi.getDailyReport({
        date: period,
        branchId: branchId || undefined,
      }),
    enabled: view === 'daily' && rangeCheck.valid,
    placeholderData: keepPreviousData,
    refetchInterval: (q) =>
      view === 'daily' && rangeCheck.valid && q.state.data?.isPartial && isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
  });

  const weeklyQuery = useQuery({
    queryKey: ['clientReport', 'weekly', period, branchId],
    queryFn: () =>
      clientApi.getWeeklyReport({
        weekStart: period,
        branchId: branchId || undefined,
      }),
    enabled: view === 'weekly' && rangeCheck.valid,
    placeholderData: keepPreviousData,
    refetchInterval: (q) =>
      view === 'weekly' && rangeCheck.valid && q.state.data?.isPartial && isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
  });

  const monthlyQuery = useQuery({
    queryKey: ['clientReport', 'monthly', period, branchId],
    queryFn: () =>
      clientApi.getMonthlyReport({
        month: period,
        branchId: branchId || undefined,
      }),
    enabled: view === 'monthly' && rangeCheck.valid,
    placeholderData: keepPreviousData,
    refetchInterval: (q) =>
      view === 'monthly' && rangeCheck.valid && q.state.data?.isPartial && isTabVisible ? 60_000 : false,
    refetchIntervalInBackground: false,
  });

  const activeQuery =
    view === 'daily' ? dailyQuery : view === 'weekly' ? weeklyQuery : monthlyQuery;

  const normalizedDaily = useMemo(
    () => (view === 'daily' && dailyQuery.data !== undefined ? normalizeDailyReport(dailyQuery.data) : null),
    [view, dailyQuery.data]
  );
  const normalizedWeekly = useMemo(
    () => (view === 'weekly' && weeklyQuery.data !== undefined ? normalizeWeeklyReport(weeklyQuery.data) : null),
    [view, weeklyQuery.data]
  );
  const normalizedMonthly = useMemo(
    () => (view === 'monthly' && monthlyQuery.data !== undefined ? normalizeMonthlyReport(monthlyQuery.data) : null),
    [view, monthlyQuery.data]
  );

  const activeReport =
    view === 'daily' ? normalizedDaily : view === 'weekly' ? normalizedWeekly : normalizedMonthly;
  const hasUnexpectedResponse = Boolean(activeQuery.data !== undefined && !activeReport && !activeQuery.error);
  const isInitialLoading = activeQuery.isLoading && activeQuery.data === undefined;
  const isFetching = activeQuery.isFetching;

  // Download Menu, Quick PDFs, Lightbox, Toast state
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [isDownloadingMain, setIsDownloadingMain] = useState(false);
  const [downloadingIncidentId, setDownloadingIncidentId] = useState<string | null>(null);
  const [downloadingDayPdf, setDownloadingDayPdf] = useState<string | null>(null);
  const [downloadingWeekPdf, setDownloadingWeekPdf] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [lightbox, setLightbox] = useState<{ images: LightboxImageItem[]; index: number } | null>(null);

  const downloadWrapRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((next: ToastState) => {
    setToast(next);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    if (next.kind === 'success') {
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 5000);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!downloadMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (downloadWrapRef.current && !downloadWrapRef.current.contains(e.target as Node)) {
        setDownloadMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDownloadMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [downloadMenuOpen]);

  // Period Navigation Handlers (only user actions update URL hash)
  const handleSwitchView = (nextView: ReportPeriodType) => {
    if (nextView === view) return;
    const nextPeriod = switchPeriodNearest(view, period, nextView, todayStr);
    updateUserSelection(nextView, nextPeriod, branchId);
  };

  const canGoPrev = useMemo(() => {
    if (view === 'daily') return isValidPlainDate(period) && period > minDate;
    if (view === 'weekly') return isValidPlainDate(period) && period > minMonday;
    return isValidPlainMonth(period) && period > minMonth;
  }, [view, period, minDate, minMonday, minMonth]);

  const canGoNext = useMemo(() => {
    if (view === 'daily') return isValidPlainDate(period) && period < todayStr;
    if (view === 'weekly') return isValidPlainDate(period) && period < currentMonday;
    return isValidPlainMonth(period) && period < currentMonth;
  }, [view, period, todayStr, currentMonday, currentMonth]);

  const isAtCurrentPeriod = useMemo(() => {
    if (view === 'daily') return period === todayStr;
    if (view === 'weekly') return period === currentMonday;
    return period === currentMonth;
  }, [view, period, todayStr, currentMonday, currentMonth]);

  const handleStepPeriod = (dir: -1 | 1) => {
    if (dir === -1 && !canGoPrev) return;
    if (dir === 1 && !canGoNext) return;
    if (view === 'daily') {
      updateUserSelection('daily', addDaysPlain(period, dir), branchId);
    } else if (view === 'weekly') {
      updateUserSelection('weekly', addDaysPlain(period, dir * 7), branchId);
    } else {
      updateUserSelection('monthly', addMonthsPlain(period, dir), branchId);
    }
  };

  const handleJumpCurrent = () => {
    if (view === 'daily') updateUserSelection('daily', todayStr, branchId);
    else if (view === 'weekly') updateUserSelection('weekly', currentMonday, branchId);
    else updateUserSelection('monthly', currentMonth, branchId);
  };

  // Drill-down handlers
  const openWeeklyFromMonthly = (weekStart: string) => {
    updateUserSelection('weekly', weekStart, branchId);
  };

  const openDailyFromDrill = (dateStr: string) => {
    updateUserSelection('daily', dateStr, branchId);
  };

  const handleUpOneLevel = () => {
    if (view === 'daily') {
      const targetMonday = getMondayOfWeek(isValidPlainDate(period) ? period : todayStr);
      const clamped = targetMonday < minMonday ? minMonday : targetMonday > currentMonday ? currentMonday : targetMonday;
      updateUserSelection('weekly', clamped, branchId);
    } else if (view === 'weekly') {
      const targetMonth = (isValidPlainDate(period) ? period : todayStr).slice(0, 7);
      const clamped = targetMonth < minMonth ? minMonth : targetMonth > currentMonth ? currentMonth : targetMonth;
      updateUserSelection('monthly', clamped, branchId);
    }
  };

  // Downloads
  const activeBranchName = resolveBranchName(branchId, branches);

  const handleMainDownload = async (format: 'pdf' | 'xlsx') => {
    setDownloadMenuOpen(false);
    if (!rangeCheck.valid) return;
    setIsDownloadingMain(true);

    const runDownload = async () => {
      setIsDownloadingMain(true);
      try {
        const { blob } = await clientApi.exportOperationalReport({
          period: view,
          date: view === 'daily' ? period : undefined,
          weekStart: view === 'weekly' ? period : undefined,
          month: view === 'monthly' ? period : undefined,
          branchId: branchId || undefined,
          format,
        });
        const filename = buildFriendlyExportFilename({
          period: view,
          date: view === 'daily' ? period : undefined,
          weekStart: view === 'weekly' ? period : undefined,
          month: view === 'monthly' ? period : undefined,
          branchName: activeBranchName,
          format,
        });
        triggerBlobSave(blob, filename);
        showToast({ kind: 'success', message: `Downloaded ${filename}` });
      } catch (err: any) {
        showToast({
          kind: 'error',
          message: err?.message || `Failed to download ${format.toUpperCase()} report.`,
          retryAction: runDownload,
        });
      } finally {
        setIsDownloadingMain(false);
      }
    };

    await runDownload();
  };

  const handleDownloadDayPdf = async (dateStr: string) => {
    setDownloadingDayPdf(dateStr);
    try {
      const { blob } = await clientApi.exportOperationalReport({
        period: 'daily',
        date: dateStr,
        branchId: branchId || undefined,
        format: 'pdf',
      });
      const filename = buildFriendlyExportFilename({
        period: 'daily',
        date: dateStr,
        branchName: activeBranchName,
        format: 'pdf',
      });
      triggerBlobSave(blob, filename);
      showToast({ kind: 'success', message: `Downloaded ${filename}` });
    } catch (err: any) {
      showToast({
        kind: 'error',
        message: err?.message || 'Failed to download daily PDF.',
        retryAction: () => handleDownloadDayPdf(dateStr),
      });
    } finally {
      setDownloadingDayPdf(null);
    }
  };

  const handleDownloadWeekPdf = async (weekStart: string) => {
    setDownloadingWeekPdf(weekStart);
    try {
      const { blob } = await clientApi.exportOperationalReport({
        period: 'weekly',
        weekStart,
        branchId: branchId || undefined,
        format: 'pdf',
      });
      const filename = buildFriendlyExportFilename({
        period: 'weekly',
        weekStart,
        branchName: activeBranchName,
        format: 'pdf',
      });
      triggerBlobSave(blob, filename);
      showToast({ kind: 'success', message: `Downloaded ${filename}` });
    } catch (err: any) {
      showToast({
        kind: 'error',
        message: err?.message || 'Failed to download weekly PDF.',
        retryAction: () => handleDownloadWeekPdf(weekStart),
      });
    } finally {
      setDownloadingWeekPdf(null);
    }
  };

  const handleDownloadIncidentPdf = async (inc: ReportIncidentItem) => {
    setDownloadingIncidentId(inc.id);
    try {
      const blob = await clientApi.downloadIncidentPdf(inc.id);
      const filename = `RSG-Incident-${inc.incident_number}.pdf`;
      triggerBlobSave(blob, filename);
      showToast({ kind: 'success', message: `Downloaded ${filename}` });
    } catch (err: any) {
      showToast({
        kind: 'error',
        message: err?.message || 'Failed to download incident PDF.',
        retryAction: () => handleDownloadIncidentPdf(inc),
      });
    } finally {
      setDownloadingIncidentId(null);
    }
  };

  // Breadcrumb calculation
  const breadcrumbInfo = useMemo(() => {
    if (view === 'monthly') {
      const monthLabel = formatShortMonthLabel(period);
      return {
        monthCode: period,
        monthLabel,
        weekStart: null as string | null,
        weekLabel: null as string | null,
        dayLabel: null as string | null,
      };
    }
    if (view === 'weekly') {
      const valid = isValidPlainDate(period);
      const wkEnd = valid ? addDaysPlain(period, 6) : period;
      const monthCode = period.slice(0, 7);
      return {
        monthCode,
        monthLabel: formatShortMonthLabel(monthCode),
        weekStart: period,
        weekLabel: formatWeekBreadcrumbLabel(period, wkEnd),
        dayLabel: null as string | null,
      };
    }
    const valid = isValidPlainDate(period);
    const wkMon = valid ? getMondayOfWeek(period) : currentMonday;
    const wkEnd = addDaysPlain(wkMon, 6);
    const monthCode = period.slice(0, 7);
    return {
      monthCode,
      monthLabel: formatShortMonthLabel(monthCode),
      weekStart: wkMon,
      weekLabel: formatWeekBreadcrumbLabel(wkMon, wkEnd),
      dayLabel: formatDayShort(period),
    };
  }, [view, period, currentMonday]);

  const currentPeriodButtonLabel =
    view === 'daily' ? 'Today' : view === 'weekly' ? 'This week' : 'This month';

  const errorMessage =
    activeQuery.error instanceof Error
      ? activeQuery.error.message
      : activeQuery.error
      ? 'Unable to load report data.'
      : hasUnexpectedResponse
      ? 'The report service returned an unexpected response format.'
      : null;

  const failingPath = useMemo(() => {
    if (activeQuery.error instanceof ApiClientError && activeQuery.error.path) {
      return activeQuery.error.path;
    }
    if (!errorMessage) return undefined;
    const q = new URLSearchParams();
    if (view === 'daily') q.append('date', period);
    else if (view === 'weekly') q.append('weekStart', period);
    else q.append('month', period);
    if (branchId) q.append('branchId', branchId);
    const qs = q.toString() ? `?${q.toString()}` : '';
    return `/api/client/reports/${view}${qs}`;
  }, [activeQuery.error, errorMessage, view, period, branchId]);

  const emptySuggestions = useMemo(() => {
    const list: Array<{ label: string; onClick: () => void }> = [];
    if (view === 'daily') {
      if (canGoPrev) {
        const prev = addDaysPlain(period, -1);
        list.push({
          label: `Try ${formatDayShort(prev)}`,
          onClick: () => updateUserSelection('daily', prev, branchId),
        });
      }
      if (canGoNext) {
        const next = addDaysPlain(period, 1);
        list.push({
          label: `Try ${formatDayShort(next)}`,
          onClick: () => updateUserSelection('daily', next, branchId),
        });
      }
      list.push({
        label: 'View this week',
        onClick: () => {
          const mon = getMondayOfWeek(isValidPlainDate(period) ? period : todayStr);
          updateUserSelection('weekly', mon < minMonday ? minMonday : mon, branchId);
        },
      });
    } else if (view === 'weekly') {
      if (canGoPrev) {
        const prevWk = addDaysPlain(period, -7);
        list.push({
          label: 'Previous week',
          onClick: () => updateUserSelection('weekly', prevWk, branchId),
        });
      }
      list.push({
        label: 'View this month',
        onClick: () => updateUserSelection('monthly', period.slice(0, 7), branchId),
      });
    } else if (canGoPrev) {
      const prevMo = addMonthsPlain(period, -1);
      list.push({
        label: `Try ${formatShortMonthLabel(prevMo)}`,
        onClick: () => updateUserSelection('monthly', prevMo, branchId),
      });
    }
    return list;
  }, [view, period, branchId, todayStr, canGoPrev, canGoNext, minMonday, updateUserSelection]);

  return (
    <div className="cp-reports-root">
      <div className="cp-reports-container">
        {/* Page Header + Controls Card */}
        <header
          className="cp-card cp-rep-header-card cp-enter"
          style={{ '--stagger': 0 } as React.CSSProperties}
        >
          <div className="cp-rep-header-top">
            <div>
              <h1 className="cp-title">Reports</h1>
              <p className="cp-rep-subtitle">
                Daily, weekly and monthly reports for your sites. View here or download.
              </p>
            </div>

            <div className="cp-rep-meta-row">
              {activeReport?.isPartial && (
                <span className="cp-live-chip" aria-label="Live report: today so far">
                  <span className="cp-dot-wrap" aria-hidden="true">
                    <span className="cp-dot-ping" style={{ backgroundColor: 'var(--color-success)' }} />
                    <span className="cp-dot-core" style={{ backgroundColor: 'var(--color-success)' }} />
                  </span>
                  <span>Today so far</span>
                </span>
              )}

              {activeReport?.generatedAt && (
                <span className="cp-chip-neutral cp-num">
                  Generated at {formatHhmm(activeReport.generatedAt)}
                </span>
              )}

              <button
                type="button"
                className="cp-icon-refresh"
                onClick={() => activeQuery.refetch()}
                disabled={isFetching || !rangeCheck.valid}
                aria-label="Refresh report"
                title="Refresh report"
              >
                <RefreshCw size={14} className={isFetching ? 'cp-spin' : undefined} />
              </button>
            </div>
          </div>

          {/* Toolbar */}
          <div className="cp-rep-toolbar">
            <div className="cp-rep-toolbar-left">
              {/* Segmented Control: Daily | Weekly | Monthly */}
              <div className="cp-range-group" role="group" aria-label="Report period type">
                {(['daily', 'weekly', 'monthly'] as const).map((mode) => {
                  const active = view === mode;
                  const label = mode === 'daily' ? 'Daily' : mode === 'weekly' ? 'Weekly' : 'Monthly';
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      className={`cp-range-btn${active ? ' is-active' : ''}`}
                      onClick={() => handleSwitchView(mode)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Period Picker + Prev / Next + Today/This week/This month */}
              <div className="cp-rep-period-nav" role="group" aria-label="Select report period">
                <button
                  type="button"
                  className="cp-rep-nav-arrow"
                  onClick={() => handleStepPeriod(-1)}
                  disabled={!canGoPrev}
                  aria-label={`Previous ${view === 'daily' ? 'day' : view === 'weekly' ? 'week' : 'month'}`}
                >
                  <ChevronLeft size={16} />
                </button>

                {view === 'daily' && (
                  <input
                    type="date"
                    className="cp-rep-date-input cp-num"
                    aria-label="Report date"
                    value={isValidPlainDate(period) ? period : todayStr}
                    min={minDate}
                    max={todayStr}
                    onChange={(e) => {
                      if (e.target.value && isValidPlainDate(e.target.value)) {
                        updateUserSelection('daily', e.target.value, branchId);
                      }
                    }}
                  />
                )}

                {view === 'weekly' && (
                  <span className="cp-rep-week-label cp-num">
                    {formatWeekRangeLabel(period)}
                  </span>
                )}

                {view === 'monthly' && (
                  <input
                    type="month"
                    className="cp-rep-date-input cp-num"
                    aria-label="Report month"
                    value={isValidPlainMonth(period) ? period : currentMonth}
                    min={minMonth}
                    max={currentMonth}
                    onChange={(e) => {
                      if (e.target.value && isValidPlainMonth(e.target.value)) {
                        updateUserSelection('monthly', e.target.value, branchId);
                      }
                    }}
                  />
                )}

                <button
                  type="button"
                  className="cp-rep-nav-arrow"
                  onClick={() => handleStepPeriod(1)}
                  disabled={!canGoNext}
                  aria-label={`Next ${view === 'daily' ? 'day' : view === 'weekly' ? 'week' : 'month'}`}
                >
                  <ChevronRight size={16} />
                </button>

                <button
                  type="button"
                  className="cp-rep-today-btn"
                  disabled={isAtCurrentPeriod}
                  onClick={handleJumpCurrent}
                >
                  {currentPeriodButtonLabel}
                </button>
              </div>
            </div>

            <div className="cp-rep-toolbar-right">
              {/* Branch Select */}
              <label className="cp-filter-field">
                <span className="cp-filter-label">Branch</span>
                <select
                  className="cp-select"
                  aria-label="Filter report by branch"
                  value={branchId}
                  onChange={(e) => updateUserSelection(view, period, e.target.value)}
                >
                  <option value="">All branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>

              {/* Primary Red Download Menu (PDF / Excel) */}
              <div className="cp-rep-download-wrap" ref={downloadWrapRef}>
                <button
                  type="button"
                  className="cp-action-btn cp-action-btn-primary"
                  aria-haspopup="menu"
                  aria-expanded={downloadMenuOpen}
                  disabled={!rangeCheck.valid || isDownloadingMain}
                  onClick={() => setDownloadMenuOpen((o) => !o)}
                >
                  {isDownloadingMain ? (
                    <Loader2 size={15} className="cp-spin" aria-hidden="true" />
                  ) : (
                    <Download size={15} aria-hidden="true" />
                  )}
                  <span>Download</span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>

                {downloadMenuOpen && (
                  <div className="cp-rep-download-menu" role="menu" aria-label="Download format">
                    <button
                      type="button"
                      role="menuitem"
                      className="cp-rep-download-item"
                      onClick={() => handleMainDownload('pdf')}
                    >
                      <FileText size={15} style={{ color: 'var(--color-primary)' }} aria-hidden="true" />
                      <span>Download PDF</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="cp-rep-download-item"
                      onClick={() => handleMainDownload('xlsx')}
                    >
                      <FileSpreadsheet size={15} style={{ color: 'var(--color-success)' }} aria-hidden="true" />
                      <span>Download Excel (.xlsx)</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Drill-Down Breadcrumb & Up One Level */}
        <nav className="cp-rep-breadcrumb-bar" aria-label="Report drill-down breadcrumb">
          <div className="cp-rep-breadcrumb-list">
            {view === 'monthly' ? (
              <span className="cp-rep-crumb-current">Monthly {breadcrumbInfo.monthLabel}</span>
            ) : (
              <button
                type="button"
                className="cp-rep-crumb-btn"
                onClick={() => {
                  const targetMo =
                    breadcrumbInfo.monthCode < minMonth
                      ? minMonth
                      : breadcrumbInfo.monthCode > currentMonth
                      ? currentMonth
                      : breadcrumbInfo.monthCode;
                  updateUserSelection('monthly', targetMo, branchId);
                }}
              >
                Monthly {breadcrumbInfo.monthLabel}
              </button>
            )}

            {(view === 'weekly' || view === 'daily') && breadcrumbInfo.weekLabel && (
              <>
                <ChevronRight size={13} style={{ color: 'var(--dash-text-muted)' }} aria-hidden="true" />
                {view === 'weekly' ? (
                  <span className="cp-rep-crumb-current">{breadcrumbInfo.weekLabel}</span>
                ) : (
                  <button
                    type="button"
                    className="cp-rep-crumb-btn"
                    onClick={() => {
                      const wk = breadcrumbInfo.weekStart || currentMonday;
                      const clamped = wk < minMonday ? minMonday : wk > currentMonday ? currentMonday : wk;
                      updateUserSelection('weekly', clamped, branchId);
                    }}
                  >
                    {breadcrumbInfo.weekLabel}
                  </button>
                )}
              </>
            )}

            {view === 'daily' && breadcrumbInfo.dayLabel && (
              <>
                <ChevronRight size={13} style={{ color: 'var(--dash-text-muted)' }} aria-hidden="true" />
                <span className="cp-rep-crumb-current">{breadcrumbInfo.dayLabel}</span>
              </>
            )}
          </div>

          {view !== 'monthly' && (
            <button
              type="button"
              className="cp-link-btn"
              onClick={handleUpOneLevel}
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>Up one level</span>
            </button>
          )}
        </nav>

        {/* Main Content States */}
        {!rangeCheck.valid ? (
          <ReportErrorState
            title="Selected period is not available"
            message={rangeCheck.reason || 'Selected period is outside the allowed 24-month range.'}
            onRetry={handleJumpCurrent}
          />
        ) : isInitialLoading ? (
          <ReportLoadingSkeleton mode={view} />
        ) : errorMessage && !activeReport ? (
          <ReportErrorState
            title="This report is not available right now"
            message={errorMessage}
            failingPath={failingPath}
            onRetry={() => activeQuery.refetch()}
          />
        ) : isReportEmpty(view, activeReport) ? (
          <ReportEmptyState
            title={`No activity was recorded ${view === 'daily' ? 'on this day' : view === 'weekly' ? 'in this week' : 'in this month'}`}
            description="No scheduled shifts, guard hours, security log entries, or incidents were logged for the selected period and branch filter."
            suggestions={emptySuggestions}
          />
        ) : (
          <>
            {errorMessage && (
              <ReportErrorState
                title="This report is not available right now"
                message={errorMessage}
                failingPath={failingPath}
                onRetry={() => activeQuery.refetch()}
              />
            )}

            {view === 'daily' && normalizedDaily && (
              <DailyReportView
                report={normalizedDaily}
                isAllBranches={!branchId}
                sectionResetKey={`${view}:${period}:${branchId}`}
                onRetry={() => activeQuery.refetch()}
                downloadingIncidentId={downloadingIncidentId}
                onDownloadIncidentPdf={handleDownloadIncidentPdf}
                onOpenLightbox={(images, index) => setLightbox({ images, index })}
              />
            )}

            {view === 'weekly' && normalizedWeekly && (
              <WeeklyReportView
                report={normalizedWeekly}
                todayStr={todayStr}
                sectionResetKey={`${view}:${period}:${branchId}`}
                onRetry={() => activeQuery.refetch()}
                downloadingIncidentId={downloadingIncidentId}
                downloadingDayPdf={downloadingDayPdf}
                onSelectDay={openDailyFromDrill}
                onDownloadDayPdf={handleDownloadDayPdf}
                onDownloadIncidentPdf={handleDownloadIncidentPdf}
                onOpenLightbox={(images, index) => setLightbox({ images, index })}
              />
            )}

            {view === 'monthly' && normalizedMonthly && (
              <MonthlyReportView
                report={normalizedMonthly}
                todayStr={todayStr}
                minWeekStart={minMonday}
                sectionResetKey={`${view}:${period}:${branchId}`}
                onRetry={() => activeQuery.refetch()}
                downloadingIncidentId={downloadingIncidentId}
                downloadingWeekPdf={downloadingWeekPdf}
                onSelectWeek={openWeeklyFromMonthly}
                onSelectDay={openDailyFromDrill}
                onDownloadWeekPdf={handleDownloadWeekPdf}
                onDownloadIncidentPdf={handleDownloadIncidentPdf}
                onOpenLightbox={(images, index) => setLightbox({ images, index })}
              />
            )}
          </>
        )}
      </div>

      {/* Keyboard-accessible Lightbox */}
      {lightbox && (
        <ReportLightbox
          images={lightbox.images}
          index={lightbox.index}
          onClose={() => setLightbox(null)}
          onChangeIndex={(nextIdx) =>
            setLightbox((prev) => (prev ? { ...prev, index: nextIdx } : null))
          }
        />
      )}

      {/* Download Success / Error Toast */}
      {toast && (
        <div
          className={`cp-rep-toast ${toast.kind === 'error' ? 'is-error' : 'is-success'}`}
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          <span style={{ flex: 1 }}>{toast.message}</span>
          {toast.kind === 'error' && toast.retryAction && (
            <button
              type="button"
              className="cp-retry-btn"
              onClick={() => {
                const retry = toast.retryAction;
                setToast(null);
                retry?.();
              }}
            >
              Retry
            </button>
          )}
          <button
            type="button"
            className="cp-link-btn"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
};
