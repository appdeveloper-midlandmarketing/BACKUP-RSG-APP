import React, { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  HelpCircle,
  Lock,
  MessageSquare,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
} from 'lucide-react';
import { api } from '../../../api/client';
import { useAuth } from '../../../context/AuthContext';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { Modal } from '../../../components/common/Modal';
import { createRequestId, payrollApi } from '../api';
import type {
  PayrollTicketCategory,
  PayrollTicketOutcome,
  PayrollTicketStatus,
} from '../types';
import {
  formatDateTimeUk,
  formatMinutesAsHours,
  formatMoneyPence,
  formatPeriodRange,
  formatShortDayDate,
  formatTicketAge,
  getAdjustmentTypeLabel,
  getDayStatusBadgeClass,
  getDayStatusLabel,
  getTicketCategoryLabel,
  getTicketOutcomeLabel,
  getTicketStatusBadgeClass,
  getTicketStatusLabel,
  isPeriodApprovedFrozen,
} from '../utils';
import { PayrollAdminGate } from '../components/PayrollAdminGate';
import { PayrollPageSkeleton } from '../components/PayrollSkeleton';
import { AddAdjustmentModal } from '../components/AdjustmentModals';
import '../payroll.css';

type QueueTab = 'all' | 'open' | 'mine';

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_FILES = 3;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export const PayQueriesPage: React.FC = () => {
  const { user: authUser } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // URL-synced filters & selected ticket
  const activeTab = (searchParams.get('tab') as QueueTab) || 'open';
  const selectedTicketId = searchParams.get('ticket') || '';
  const periodFilter = searchParams.get('period') || '';

  const [statusFilter, setStatusFilter] = useState<'ALL' | PayrollTicketStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | PayrollTicketCategory>('ALL');
  const [guardFilter, setGuardFilter] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [searchText, setSearchText] = useState('');

  // Mutations & detail controls
  const [actionError, setActionError] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyFiles, setReplyFiles] = useState<File[]>([]);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isUpdatingOwner, setIsUpdatingOwner] = useState(false);

  // Quick Add Adjustment & Resolve modal state
  const [addAdjOpen, setAddAdjOpen] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [resolveOutcome, setResolveOutcome] = useState<PayrollTicketOutcome>('NO_CHANGE');
  const [resolveNote, setResolveNote] = useState('');
  const [resolveAdjustmentId, setResolveAdjustmentId] = useState('');
  const [isResolving, setIsResolving] = useState(false);

  const updateUrlParam = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    setSearchParams(next, { replace: false });
  };

  // Data queries
  const settingsQuery = useQuery({
    queryKey: ['payroll', 'settings'],
    queryFn: () => payrollApi.getSettings(),
  });

  const periodsQuery = useQuery({
    queryKey: ['payroll', 'periods'],
    queryFn: () => payrollApi.listPeriods({ limit: 50 }),
  });

  const ticketsQuery = useQuery({
    queryKey: ['payroll', 'tickets', 'queue'],
    queryFn: () => payrollApi.listTickets(),
  });

  const employeesQuery = useQuery({
    queryKey: ['employees', 'list'],
    queryFn: () => api.getEmployees({ limit: 100 }),
  });

  const detailQuery = useQuery({
    queryKey: ['payroll', 'ticket', selectedTicketId],
    queryFn: () => payrollApi.getTicketDetail(selectedTicketId),
    enabled: Boolean(selectedTicketId),
  });

  const selectedTicket = detailQuery.data?.ticket || null;

  // Adjustments for that guard (includes adjustments routed to the next open period)
  const guardPeriodAdjustmentsQuery = useQuery({
    queryKey: ['payroll', 'adjustments', 'user', selectedTicket?.user_id || ''],
    queryFn: () =>
      payrollApi.listAdjustments({
        user_id: selectedTicket?.user_id,
      }),
    enabled: Boolean(selectedTicket?.user_id),
  });

  const currency = settingsQuery.data?.currency || 'GBP';
  const periods = useMemo(
    () => periodsQuery.data?.periods || [],
    [periodsQuery.data?.periods]
  );

  const periodById = useMemo(() => {
    const map = new Map<string, (typeof periods)[number]>();
    for (const p of periods) map.set(p.id, p);
    return map;
  }, [periods]);

  const { adminUsers, guardUsers } = useMemo(() => {
    const raw: any = employeesQuery.data;
    const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    const admins: Array<{ id: string; name: string }> = [];
    const guards: Array<{ id: string; name: string }> = [];
    for (const e of list) {
      if (!e?.id) continue;
      const item = { id: String(e.id), name: String(e.name || e.email || e.id) };
      if (e.role === 'admin' || e.role === 'manager') {
        admins.push(item);
      } else {
        guards.push(item);
      }
    }
    if (authUser?.id && !admins.some((a) => a.id === authUser.id)) {
      admins.unshift({ id: authUser.id, name: authUser.name || authUser.email || 'Me' });
    }
    admins.sort((a, b) => a.name.localeCompare(b.name));
    guards.sort((a, b) => a.name.localeCompare(b.name));
    return { adminUsers: admins, guardUsers: guards };
  }, [employeesQuery.data, authUser]);

  const filteredTickets = useMemo(() => {
    const all = ticketsQuery.data || [];
    return all.filter((t) => {
      if (activeTab === 'open' && t.status === 'RESOLVED') return false;
      if (activeTab === 'mine' && t.owner_id !== authUser?.id) return false;
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
      if (guardFilter && t.user_id !== guardFilter) return false;
      if (periodFilter && t.period_id !== periodFilter) return false;
      if (ownerFilter === '__unassigned__' && t.owner_id !== null) return false;
      if (ownerFilter && ownerFilter !== '__unassigned__' && t.owner_id !== ownerFilter) {
        return false;
      }
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        const matches =
          t.ticket_number.toLowerCase().includes(q) ||
          t.subject.toLowerCase().includes(q) ||
          (t.user_name || '').toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [
    ticketsQuery.data,
    activeTab,
    authUser?.id,
    statusFilter,
    categoryFilter,
    guardFilter,
    periodFilter,
    ownerFilter,
    searchText,
  ]);

  const tabCounts = useMemo(() => {
    const all = ticketsQuery.data || [];
    return {
      all: all.length,
      open: all.filter((t) => t.status !== 'RESOLVED').length,
      mine: all.filter((t) => t.owner_id === authUser?.id).length,
    };
  }, [ticketsQuery.data, authUser?.id]);

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['payroll', 'tickets'] });
    if (selectedTicketId) {
      queryClient.invalidateQueries({ queryKey: ['payroll', 'ticket', selectedTicketId] });
    }
    if (selectedTicket?.user_id) {
      queryClient.invalidateQueries({
        queryKey: ['payroll', 'adjustments', 'user', selectedTicket.user_id],
      });
    }
  };

  const handleAssignOwner = async (ownerId: string) => {
    if (!selectedTicket) return;
    setActionError(null);
    setIsUpdatingOwner(true);
    try {
      await payrollApi.updateTicket(selectedTicket.id, {
        request_id: createRequestId(),
        owner_id: ownerId || null,
      });
      refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to assign owner.');
    } finally {
      setIsUpdatingOwner(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = Array.from(e.target.files || []);
    setActionError(null);
    if (chosen.length > MAX_FILES) {
      setActionError(`You can attach up to ${MAX_FILES} files per reply.`);
      return;
    }
    for (const f of chosen) {
      if (!ALLOWED_MIME_TYPES.includes(f.type)) {
        setActionError(`Unsupported file type "${f.name}". Allowed: JPG, PNG, PDF.`);
        return;
      }
      if (f.size > MAX_FILE_BYTES) {
        setActionError(`File "${f.name}" exceeds the 5 MB limit.`);
        return;
      }
    }
    setReplyFiles(chosen);
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    if (!replyText.trim()) {
      setActionError('Enter a reply message before sending.');
      return;
    }
    setActionError(null);
    setIsSendingReply(true);
    try {
      await payrollApi.addTicketMessage(selectedTicket.id, {
        request_id: createRequestId(),
        message: replyText.trim(),
        files: replyFiles,
      });
      setReplyText('');
      setReplyFiles([]);
      refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket) return;
    if (!resolveNote.trim()) {
      setActionError('Enter a resolution note that the guard can read.');
      return;
    }
    setActionError(null);
    setIsResolving(true);
    try {
      await payrollApi.resolveTicket(selectedTicket.id, {
        request_id: createRequestId(),
        outcome: resolveOutcome,
        note: resolveNote.trim(),
        linked_adjustment_id: resolveAdjustmentId || null,
      });
      setResolveOpen(false);
      setResolveNote('');
      setResolveAdjustmentId('');
      refreshAll();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to resolve query.');
    } finally {
      setIsResolving(false);
    }
  };

  const selectedTicketPeriod = selectedTicket ? periodById.get(selectedTicket.period_id) || null : null;
  const isTicketPeriodLocked = isPeriodApprovedFrozen(selectedTicketPeriod?.status);

  const dayRecordForTicket = useMemo(() => {
    const records = detailQuery.data?.daily_calculation?.records || [];
    if (records.length === 0) return null;
    if (selectedTicket?.work_date) {
      return (
        records.find(
          (r) => r.work_date.slice(0, 10) === selectedTicket.work_date?.slice(0, 10)
        ) || records[0]
      );
    }
    return records[0];
  }, [detailQuery.data, selectedTicket]);

  const loadError =
    ticketsQuery.error instanceof Error
      ? ticketsQuery.error.message
      : detailQuery.error instanceof Error
      ? detailQuery.error.message
      : null;

  return (
    <PayrollAdminGate>
      <div className="pr-page">
        <div className="pr-header">
          <div>
            <h1 className="pr-title">Pay Queries</h1>
            <p className="pr-subtitle">
              Answer guard pay questions, inspect the day&apos;s pay calculation, and link
              adjustments without editing messages or attendance.
            </p>
          </div>
          <div className="pr-actions">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw size={14} />}
              onClick={refreshAll}
              disabled={ticketsQuery.isFetching || detailQuery.isFetching}
            >
              Refresh
            </Button>
          </div>
        </div>

        <ErrorBanner message={loadError || actionError} onDismiss={() => setActionError(null)} />

        {/* Tabs */}
        <div className="pr-tabs" role="tablist">
          {(['all', 'open', 'mine'] as QueueTab[]).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              className={`pr-tab ${activeTab === tab ? 'pr-tab--active' : ''}`}
              onClick={() => updateUrlParam({ tab })}
            >
              {tab === 'all' && `All (${tabCounts.all})`}
              {tab === 'open' && `Open (${tabCounts.open})`}
              {tab === 'mine' && `Mine (${tabCounts.mine})`}
            </button>
          ))}
        </div>

        {ticketsQuery.isLoading ? (
          <PayrollPageSkeleton rows={6} />
        ) : (
          <div className="pr-queries-split">
            {/* Left column: Filters + Queue Table */}
            <Card
              title="Query Queue"
              subtitle={`${filteredTickets.length} query${
                filteredTickets.length === 1 ? '' : ' queries'
              }`}
            >
              <div className="pr-filters" style={{ marginBottom: 14 }}>
                <input
                  type="search"
                  className="pr-input"
                  placeholder="Search ticket #, subject, guard..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  style={{ flex: '1 1 200px' }}
                />
                <select
                  className="pr-select"
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'ALL' | PayrollTicketStatus)
                  }
                  aria-label="Filter by status"
                >
                  <option value="ALL">All statuses</option>
                  <option value="OPEN">Open</option>
                  <option value="IN_REVIEW">Checking</option>
                  <option value="ANSWERED">Answered</option>
                  <option value="REOPENED">Reopened</option>
                  <option value="RESOLVED">Resolved</option>
                </select>
                <select
                  className="pr-select"
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(e.target.value as 'ALL' | PayrollTicketCategory)
                  }
                  aria-label="Filter by category"
                >
                  <option value="ALL">All categories</option>
                  <option value="missing_hours">Missing hours</option>
                  <option value="wrong_rate">Wrong rate</option>
                  <option value="overtime_not_paid">Overtime not paid</option>
                  <option value="leave_pay">Leave pay</option>
                  <option value="deduction">Deduction</option>
                  <option value="other">Other</option>
                </select>
                <select
                  className="pr-select"
                  value={guardFilter}
                  onChange={(e) => setGuardFilter(e.target.value)}
                  aria-label="Filter by guard"
                >
                  <option value="">All guards</option>
                  {guardUsers.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <select
                  className="pr-select"
                  value={periodFilter}
                  onChange={(e) => updateUrlParam({ period: e.target.value || null })}
                  aria-label="Filter by pay week"
                >
                  <option value="">All weeks</option>
                  {periods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatPeriodRange(p.start_date, p.end_date)}
                    </option>
                  ))}
                </select>
                <select
                  className="pr-select"
                  value={ownerFilter}
                  onChange={(e) => setOwnerFilter(e.target.value)}
                  aria-label="Filter by owner"
                >
                  <option value="">All owners</option>
                  <option value="__unassigned__">Unassigned</option>
                  {adminUsers.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              {filteredTickets.length === 0 ? (
                <div className="pr-empty">
                  <MessageSquare size={28} />
                  <div className="pr-empty__title">No pay queries match these filters</div>
                  <p className="pr-empty__text">
                    Queries submitted by guards appear here. Switch tabs or clear filters to view
                    other queries.
                  </p>
                </div>
              ) : (
                <div className="pr-table-wrap">
                  <table className="pr-table pr-table-clickable">
                    <thead>
                      <tr>
                        <th>Guard & Subject</th>
                        <th>Category</th>
                        <th>Day / Week</th>
                        <th>Status</th>
                        <th>Owner</th>
                        <th>Age</th>
                        <th>Last Reply</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTickets.map((t) => {
                        const isSelected = t.id === selectedTicketId;
                        const weekLabel =
                          t.period_start_date && t.period_end_date
                            ? formatPeriodRange(t.period_start_date, t.period_end_date)
                            : 'Pay week';
                        return (
                          <tr
                            key={t.id}
                            className={isSelected ? 'pr-row--selected' : undefined}
                            onClick={() => updateUrlParam({ ticket: t.id })}
                          >
                            <td>
                              <div style={{ fontWeight: 700, fontSize: 13 }}>
                                {t.user_name || 'Guard'}
                              </div>
                              <div style={{ fontSize: 12.5 }}>{t.subject}</div>
                              <div className="pr-cell-hint">{t.ticket_number}</div>
                            </td>
                            <td>{getTicketCategoryLabel(t.category)}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              <div>
                                {t.work_date ? formatShortDayDate(t.work_date) : 'Whole week'}
                              </div>
                              <div className="pr-cell-hint">{weekLabel}</div>
                            </td>
                            <td>
                              <span className={`badge ${getTicketStatusBadgeClass(t.status)}`}>
                                {getTicketStatusLabel(t.status)}
                              </span>
                            </td>
                            <td>{t.owner_name || <span className="pr-muted">Unassigned</span>}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>{formatTicketAge(t.age_days)}</td>
                            <td>
                              <div>{formatDateTimeUk(t.updated_at)}</div>
                              {t.message_count !== undefined && (
                                <div className="pr-cell-hint">
                                  {t.message_count} message{t.message_count === 1 ? '' : 's'}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Right column: Selected Query Detail */}
            <Card
              title={
                selectedTicket
                  ? `${selectedTicket.ticket_number} — ${selectedTicket.subject}`
                  : 'Query Detail'
              }
              subtitle={
                selectedTicket
                  ? `${selectedTicket.user_name || 'Guard'} · ${getTicketCategoryLabel(
                      selectedTicket.category
                    )} · ${
                      selectedTicket.work_date
                        ? formatShortDayDate(selectedTicket.work_date, true)
                        : formatPeriodRange(
                            selectedTicket.period_start_date,
                            selectedTicket.period_end_date
                          )
                    }`
                  : 'Select a pay query from the queue to inspect details and reply.'
              }
            >
              {!selectedTicketId ? (
                <div className="pr-empty">
                  <HelpCircle size={30} />
                  <div className="pr-empty__title">No query selected</div>
                  <p className="pr-empty__text">
                    Pick a row from the Pay Queries queue on the left to inspect the guard&apos;s
                    message thread, attachments, daily pay calculation, and resolution actions.
                  </p>
                </div>
              ) : detailQuery.isLoading ? (
                <PayrollPageSkeleton rows={4} />
              ) : !selectedTicket ? (
                <div className="pr-empty">
                  <div className="pr-empty__title">Query not found</div>
                  <p className="pr-empty__text">
                    This query could not be loaded. Try refreshing the queue.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  {/* Quick metadata & actions */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className={`badge ${getTicketStatusBadgeClass(selectedTicket.status)}`}>
                        {getTicketStatusLabel(selectedTicket.status)}
                      </span>
                      <select
                        className="pr-select"
                        value={selectedTicket.owner_id || ''}
                        onChange={(e) => handleAssignOwner(e.target.value)}
                        disabled={isUpdatingOwner}
                        aria-label="Assign owner"
                      >
                        <option value="">Unassigned owner</option>
                        {adminUsers.map((a) => (
                          <option key={a.id} value={a.id}>
                            Owner: {a.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="pr-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Plus size={14} />}
                        onClick={() => setAddAdjOpen(true)}
                      >
                        Add adjustment
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        rightIcon={<ExternalLink size={13} />}
                        onClick={() =>
                          navigate(
                            `/payroll/periods/${selectedTicket.period_id}?user=${
                              selectedTicket.user_id
                            }${
                              selectedTicket.work_date
                                ? `&date=${selectedTicket.work_date.slice(0, 10)}`
                                : ''
                            }`
                          )
                        }
                      >
                        Open day in Period detail
                      </Button>
                      {selectedTicket.status !== 'RESOLVED' && (
                        <Button
                          variant="primary"
                          size="sm"
                          leftIcon={<CheckCircle2 size={14} />}
                          onClick={() => {
                            setResolveOutcome('NO_CHANGE');
                            setResolveNote('');
                            setResolveAdjustmentId(selectedTicket.linked_adjustment_id || '');
                            setResolveOpen(true);
                          }}
                        >
                          Resolve
                        </Button>
                      )}
                    </div>
                  </div>

                  {isTicketPeriodLocked && (
                    <div className="pr-banner pr-banner--info">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Lock size={15} />
                        <span>
                          This query is for an approved (frozen) week. Any adjustment created now
                          will go into the next running week.
                        </span>
                      </div>
                    </div>
                  )}

                  {selectedTicket.status === 'RESOLVED' && (
                    <div className="pr-banner pr-banner--success">
                      <div>
                        <strong>
                          Resolved ({getTicketOutcomeLabel(selectedTicket.resolution_outcome)})
                        </strong>
                        {selectedTicket.resolved_at && (
                          <span> · {formatDateTimeUk(selectedTicket.resolved_at)}</span>
                        )}
                        {selectedTicket.resolution_note && (
                          <div style={{ marginTop: 4 }}>{selectedTicket.resolution_note}</div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Day's pay breakdown & "Why this amount" */}
                  <div className="pr-section-box">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <h4 className="pr-section-title">
                        Day&apos;s Pay Breakdown
                        {selectedTicket.work_date
                          ? ` — ${formatShortDayDate(selectedTicket.work_date)}`
                          : ''}
                      </h4>
                      {dayRecordForTicket && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            className={`badge ${getDayStatusBadgeClass(dayRecordForTicket.status)}`}
                          >
                            {getDayStatusLabel(dayRecordForTicket.status)}
                          </span>
                          <strong className="pr-mono">
                            {formatMoneyPence(dayRecordForTicket.total_gross_pence, currency)}
                          </strong>
                        </div>
                      )}
                    </div>

                    {!dayRecordForTicket ? (
                      <div className="pr-muted">
                        No daily pay calculation record was found for this date yet.
                      </div>
                    ) : (
                      <>
                        {dayRecordForTicket.lines.length > 0 && (
                          <div className="pr-table-wrap">
                            <table className="pr-table">
                              <thead>
                                <tr>
                                  <th>Line</th>
                                  <th className="pr-num">Hours</th>
                                  <th className="pr-num">Rate</th>
                                  <th className="pr-num">Amount</th>
                                </tr>
                              </thead>
                              <tbody>
                                {dayRecordForTicket.lines.map((l, i) => (
                                  <tr key={i}>
                                    <td>
                                      <div>{l.line_type.replace(/_/g, ' ')}</div>
                                      {l.note && <div className="pr-cell-hint">{l.note}</div>}
                                    </td>
                                    <td className="pr-num">{formatMinutesAsHours(l.minutes)}</td>
                                    <td className="pr-num pr-mono">
                                      {formatMoneyPence(l.rate_pence, currency)}/hr
                                    </td>
                                    <td className="pr-num pr-mono">
                                      {formatMoneyPence(l.amount_pence, currency)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        <div>
                          <div
                            style={{
                              fontSize: 12.5,
                              fontWeight: 700,
                              marginBottom: 6,
                              color: 'var(--color-text)',
                            }}
                          >
                            Why this amount
                          </div>
                          {dayRecordForTicket.explanation.length === 0 ? (
                            <div className="pr-muted">No plain-word explanation recorded.</div>
                          ) : (
                            <ul
                              style={{
                                margin: 0,
                                paddingLeft: 18,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 4,
                                fontSize: 13,
                              }}
                            >
                              {dayRecordForTicket.explanation.map((step, i) => (
                                <li key={i}>{step}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Immutable Message Thread */}
                  <div className="pr-section-box">
                    <h4 className="pr-section-title">
                      <MessageSquare size={15} /> Conversation ({(detailQuery.data?.messages || []).length})
                    </h4>
                    <div className="pr-cell-hint">
                      Messages are permanent for audit history and cannot be edited or deleted.
                    </div>
                    <div className="pr-thread">
                      {(detailQuery.data?.messages || []).map((msg) => (
                        <div
                          key={msg.id}
                          className={`pr-msg ${
                            msg.author_role === 'admin' ? 'pr-msg--admin' : 'pr-msg--guard'
                          }`}
                        >
                          <div className="pr-msg__meta">
                            <span>
                              <strong>{msg.author_name || msg.author_id}</strong>{' '}
                              <span className="badge badge-neutral">{msg.author_role}</span>
                            </span>
                            <span>{formatDateTimeUk(msg.created_at)}</span>
                          </div>
                          <div className="pr-msg__body">{msg.body}</div>
                          {msg.attachments && msg.attachments.length > 0 && (
                            <div className="pr-att-list">
                              {msg.attachments.map((att, idx) => {
                                const isImg = att.mime_type.startsWith('image/');
                                return (
                                  <a
                                    key={`${att.file_name}-${idx}`}
                                    href={att.file_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="pr-att-card"
                                  >
                                    {isImg ? (
                                      <img src={att.file_url} alt={att.original_name} />
                                    ) : (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: 6,
                                          padding: '8px 4px',
                                        }}
                                      >
                                        <FileText size={18} />
                                        <span>PDF Document</span>
                                      </div>
                                    )}
                                    <span
                                      style={{
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                      title={att.original_name}
                                    >
                                      {att.original_name}
                                    </span>
                                  </a>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Reply box */}
                    <form
                      onSubmit={handleSendReply}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                        marginTop: 8,
                        paddingTop: 10,
                        borderTop: '1px solid var(--color-border)',
                      }}
                    >
                      <textarea
                        className="pr-textarea"
                        placeholder="Write a reply to the guard..."
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        disabled={isSendingReply}
                      />
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: 10,
                        }}
                      >
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 12.5,
                            color: 'var(--color-text-muted)',
                            cursor: 'pointer',
                          }}
                        >
                          <Paperclip size={14} />
                          <span>
                            {replyFiles.length > 0
                              ? `${replyFiles.length} ${replyFiles.length === 1 ? 'file' : 'files'} attached`
                              : 'Attach JPG, PNG, or PDF (max 3, 5 MB each)'}
                          </span>
                          <input
                            type="file"
                            multiple
                            accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                            onChange={handleFileChange}
                            style={{ display: 'none' }}
                          />
                        </label>
                        <Button
                          variant="primary"
                          size="sm"
                          type="submit"
                          leftIcon={<Send size={14} />}
                          isLoading={isSendingReply}
                          disabled={isSendingReply || !replyText.trim()}
                        >
                          Send Reply
                        </Button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}

        {/* Quick Add Adjustment Modal */}
        <AddAdjustmentModal
          isOpen={addAdjOpen}
          period={selectedTicketPeriod}
          employees={
            selectedTicket
              ? [
                  {
                    id: selectedTicket.user_id,
                    name: selectedTicket.user_name || 'Guard',
                  },
                ]
              : guardUsers
          }
          defaultUserId={selectedTicket?.user_id}
          defaultWorkDate={selectedTicket?.work_date?.slice(0, 10) || undefined}
          defaultReason={
            selectedTicket ? `Resolution for query ${selectedTicket.ticket_number}` : ''
          }
          onClose={() => setAddAdjOpen(false)}
          onCreated={(adj) => {
            setAddAdjOpen(false);
            setResolveAdjustmentId(adj.id);
            refreshAll();
          }}
        />

        {/* Resolve Query Modal */}
        <Modal
          isOpen={resolveOpen}
          onClose={() => !isResolving && setResolveOpen(false)}
          title={selectedTicket ? `Resolve ${selectedTicket.ticket_number}` : 'Resolve Query'}
          maxWidth="520px"
          footer={
            <>
              <Button
                variant="secondary"
                onClick={() => setResolveOpen(false)}
                disabled={isResolving}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                type="submit"
                form="pr-resolve-ticket-form"
                isLoading={isResolving}
                disabled={isResolving || !resolveNote.trim()}
              >
                Confirm Resolve
              </Button>
            </>
          }
        >
          <form
            id="pr-resolve-ticket-form"
            onSubmit={handleResolveSubmit}
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            {isTicketPeriodLocked && (
              <div className="pr-banner pr-banner--warning">
                <span>
                  This week is approved (frozen). Any adjustment created for this query goes into
                  the next running week — mention that in your note so the guard knows when to
                  expect it.
                </span>
              </div>
            )}

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span style={{ fontWeight: 600 }}>Outcome</span>
              <select
                className="pr-select"
                value={resolveOutcome}
                onChange={(e) => setResolveOutcome(e.target.value as PayrollTicketOutcome)}
              >
                <option value="NO_CHANGE">No change</option>
                <option value="ADJUSTMENT_CREATED">Adjustment created</option>
                <option value="ATTENDANCE_CORRECTED">Attendance corrected</option>
                <option value="OTHER">Other</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span style={{ fontWeight: 600 }}>Linked Adjustment (optional)</span>
              <select
                className="pr-select"
                value={resolveAdjustmentId}
                onChange={(e) => setResolveAdjustmentId(e.target.value)}
              >
                <option value="">None linked</option>
                {(guardPeriodAdjustmentsQuery.data || []).map((adj) => (
                  <option key={adj.id} value={adj.id}>
                    {getAdjustmentTypeLabel(adj.type)} ·{' '}
                    {adj.amount_pence !== null && adj.amount_pence !== undefined
                      ? formatMoneyPence(adj.amount_pence, currency)
                      : formatMinutesAsHours(adj.minutes)}{' '}
                    — {adj.reason}
                  </option>
                ))}
              </select>
              <span className="pr-cell-hint">
                Need to create one first? Close and use &quot;Add adjustment&quot; above, or pick an
                existing adjustment here.
              </span>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
              <span style={{ fontWeight: 600 }}>Resolution note (visible to the guard)</span>
              <textarea
                className="pr-textarea"
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                placeholder="Explain the review outcome clearly for the guard..."
                required
              />
            </label>
          </form>
        </Modal>
      </div>
    </PayrollAdminGate>
  );
};

export default PayQueriesPage;
