import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ShieldAlert,
  Phone,
  Copy,
  Check,
  MapPin,
  Calendar,
  Clock,
  Filter,
  RefreshCw,
  CheckCircle2,
  ShieldCheck,
  MessageSquarePlus,
  AlertTriangle,
  History,
  User as UserIcon,
} from 'lucide-react';
import { api } from '../../../api/client';
import { Card } from '../../../components/common/Card';
import { Button } from '../../../components/common/Button';
import { ErrorBanner } from '../../../components/common/ErrorBanner';
import { sosApi } from '../api';
import type { SosAlert, SosStatus } from '../types';
import { SOSMap } from '../components/SOSMap';
import { ResolveSosModal } from '../components/ResolveSosModal';
import { AcknowledgeModal } from '../components/AcknowledgeModal';
import { AddNoteModal } from '../components/AddNoteModal';
import {
  extractBranchTimeZone,
  formatDateInZone,
  formatDateTimeInZone,
  formatTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';

export const SOSPage: React.FC = () => {
  const { id: paramId } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Filters State
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(paramId || null);

  // Modals state
  const [resolveModalAlert, setResolveModalAlert] = useState<SosAlert | null>(null);
  const [ackModalAlert, setAckModalAlert] = useState<SosAlert | null>(null);
  const [noteModalAlert, setNoteModalAlert] = useState<SosAlert | null>(null);
  const [copiedPhone, setCopiedPhone] = useState(false);

  // 1. Fetch Branches for Filter Dropdown
  const { data: branchData } = useQuery({
    queryKey: ['sosBranches'],
    queryFn: () => api.getBranches({ limit: 100 }),
  });
  const branches = branchData?.items || [];

  // 2. Fetch SOS Alerts List
  const {
    data: listData,
    isLoading: isListLoading,
    error: listError,
    refetch: refetchList,
  } = useQuery({
    queryKey: ['sosAlerts', selectedBranchId, statusFilter, startDate, endDate],
    queryFn: () =>
      sosApi.getSosList({
        branch_id: selectedBranchId || undefined,
        status: statusFilter,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        limit: 50,
      }),
    refetchInterval: 5000, // Live poll every 5s
  });

  const alerts = listData?.items || [];

  // Auto-select first alert or paramId if not selected
  useEffect(() => {
    if (paramId) {
      setSelectedAlertId(paramId);
    } else if (!selectedAlertId && alerts.length > 0) {
      setSelectedAlertId(alerts[0].id);
    }
  }, [paramId, alerts, selectedAlertId]);

  // 3. Fetch Selected Alert Details (with full history)
  const {
    data: detailData,
    isLoading: isDetailLoading,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: ['sosDetail', selectedAlertId],
    queryFn: () => (selectedAlertId ? sosApi.getSosById(selectedAlertId) : null),
    enabled: Boolean(selectedAlertId),
    refetchInterval: 5000,
  });

  const currentAlert: SosAlert | null = detailData?.alert || null;

  // Mutations
  const ackMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) => sosApi.acknowledgeSos(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sosAlerts'] });
      queryClient.invalidateQueries({ queryKey: ['sosDetail', selectedAlertId] });
      refetchList();
      refetchDetail();
    },
  });

  const resolveMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => sosApi.resolveSos(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sosAlerts'] });
      queryClient.invalidateQueries({ queryKey: ['sosDetail', selectedAlertId] });
      refetchList();
      refetchDetail();
    },
  });

  const addNoteMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) => sosApi.addNote(id, note),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sosDetail', selectedAlertId] });
      refetchDetail();
    },
  });

  const handleCopyPhone = (phone: string) => {
    navigator.clipboard.writeText(phone);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 2000);
  };

  const activeCount = alerts.filter((a) => a.status === 'active').length;
  const ackCount = alerts.filter((a) => a.status === 'acknowledged').length;

  const getStatusBadge = (status: SosStatus) => {
    switch (status) {
      case 'active':
        return (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: 'var(--radius-sm)',
              fontSize: '11px',
              fontWeight: 800,
              textTransform: 'uppercase',
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              boxShadow: '0 0 8px rgba(235, 5, 5, 0.6)',
            }}
          >
            Active SOS
          </span>
        );
      case 'acknowledged':
        return (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: 'var(--radius-sm)',
              fontSize: '11px',
              fontWeight: 700,
              textTransform: 'uppercase',
              backgroundColor: 'var(--color-warning-bg)',
              color: 'var(--color-warning)',
              border: '1px solid var(--color-warning)',
            }}
          >
            Acknowledged
          </span>
        );
      case 'resolved':
        return (
          <span
            style={{
              padding: '3px 8px',
              borderRadius: 'var(--radius-sm)',
              fontSize: '11px',
              fontWeight: 700,
              textTransform: 'uppercase',
              backgroundColor: 'var(--color-success-bg)',
              color: 'var(--color-success)',
              border: '1px solid var(--color-success)',
            }}
          >
            Resolved
          </span>
        );
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <style>{`
        @keyframes sosPulseDot {
          0% { transform: scale(0.9); opacity: 0.6; }
          50% { transform: scale(1.3); opacity: 1; }
          100% { transform: scale(0.9); opacity: 0.6; }
        }
      `}</style>

      {/* Top Header Card */}
      <div
        style={{
          borderRadius: '16px',
          padding: '24px 28px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              backgroundColor: 'var(--color-primary)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 0 16px rgba(235, 5, 5, 0.5)',
            }}
          >
            <ShieldAlert size={26} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h1 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: 'var(--color-text)' }}>
                SOS Emergency Alerts Console
              </h1>
              {activeCount > 0 && (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '2px 8px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--color-primary)',
                    color: '#ffffff',
                    fontSize: '11px',
                    fontWeight: 800,
                  }}
                >
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: '#ffffff',
                      animation: 'sosPulseDot 1s infinite',
                    }}
                  />
                  <span>{activeCount} CRITICAL</span>
                </div>
              )}
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--color-text-muted)' }}>
              Real-time guard panic triggers, immediate geolocation tracking, and managerial closure.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              padding: '6px 14px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              fontSize: '12px',
            }}
          >
            <div>
              <span style={{ color: 'var(--color-text-muted)' }}>Active: </span>
              <strong style={{ color: activeCount > 0 ? 'var(--color-primary)' : 'var(--color-text)' }}>
                {activeCount}
              </strong>
            </div>
            <div>
              <span style={{ color: 'var(--color-text-muted)' }}>In Response: </span>
              <strong style={{ color: ackCount > 0 ? 'var(--color-warning)' : 'var(--color-text)' }}>
                {ackCount}
              </strong>
            </div>
            <div>
              <span style={{ color: 'var(--color-text-muted)' }}>Total: </span>
              <strong style={{ color: 'var(--color-text)' }}>{alerts.length}</strong>
            </div>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              refetchList();
              refetchDetail();
            }}
            leftIcon={<RefreshCw size={14} />}
          >
            Refresh
          </Button>
        </div>
      </div>

      <ErrorBanner message={listError ? (listError as any).message : null} />

      {/* ─── FILTERS BAR ──────────────────────────────────────────────────────── */}
      <div
        style={{
          borderRadius: '12px',
          padding: '14px 18px',
          backgroundColor: 'var(--color-surface)',
          border: '1px solid var(--color-border)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-text-muted)', fontSize: '13px' }}>
          <Filter size={15} />
          <span style={{ fontWeight: 600 }}>Filters:</span>
        </div>

        {/* Branch Filter */}
        <select
          value={selectedBranchId}
          onChange={(e) => setSelectedBranchId(e.target.value)}
          style={{
            padding: '7px 12px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-darker)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text)',
            fontSize: '13px',
            outline: 'none',
          }}
        >
          <option value="">All Branches</option>
          {branches.map((b: any) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>

        {/* Status Filter */}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{
            padding: '7px 12px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-darker)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text)',
            fontSize: '13px',
            outline: 'none',
          }}
        >
          <option value="all">All Statuses</option>
          <option value="active">Active (Unacknowledged)</option>
          <option value="acknowledged">Acknowledged (In Progress)</option>
          <option value="resolved">Resolved</option>
        </select>

        {/* Date Range: Start Date */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>From:</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            style={{
              padding: '6px 10px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text)',
              fontSize: '12px',
              outline: 'none',
            }}
          />
        </div>

        {/* Date Range: End Date */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>To:</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            style={{
              padding: '6px 10px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-bg-darker)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text)',
              fontSize: '12px',
              outline: 'none',
            }}
          />
        </div>

        {(selectedBranchId || statusFilter !== 'all' || startDate || endDate) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSelectedBranchId('');
              setStatusFilter('all');
              setStartDate('');
              setEndDate('');
            }}
          >
            Clear Filters
          </Button>
        )}
      </div>

      {/* ─── MAIN SPLIT VIEW: LIST & DETAILS ─────────────────────────────────── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(340px, 420px) minmax(480px, 1fr)',
          gap: '20px',
          alignItems: 'start',
        }}
      >
        {/* LEFT COLUMN: LIST OF SOS ALERTS */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              fontSize: '13px',
              fontWeight: 700,
              color: 'var(--color-text-muted)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              paddingLeft: '4px',
            }}
          >
            Emergency Incidents ({alerts.length})
          </div>

          {isListLoading ? (
            <div
              style={{
                padding: '40px 20px',
                textAlign: 'center',
                color: 'var(--color-text-muted)',
                backgroundColor: 'var(--color-surface)',
                borderRadius: '14px',
              }}
            >
              Loading SOS alerts...
            </div>
          ) : alerts.length === 0 ? (
            <div
              style={{
                padding: '40px 20px',
                textAlign: 'center',
                backgroundColor: 'var(--color-surface)',
                borderRadius: '14px',
                border: '1px solid var(--color-border)',
              }}
            >
              <ShieldCheck size={36} style={{ color: 'var(--color-success)', marginBottom: '8px' }} />
              <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text)' }}>
                No SOS Alerts Found
              </div>
              <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '4px' }}>
                No active or historical SOS alerts match your selected filters.
              </div>
            </div>
          ) : (
            alerts.map((item) => {
              const isSelected = item.id === selectedAlertId;
              const hasGuardUpdate = Boolean(item.guard_note);

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    setSelectedAlertId(item.id);
                    navigate(`/sos/${item.id}`, { replace: true });
                  }}
                  style={{
                    borderRadius: '12px',
                    padding: '14px 16px',
                    backgroundColor: isSelected ? 'var(--color-surface-hover)' : 'var(--color-surface)',
                    border: isSelected
                      ? '2px solid var(--color-primary)'
                      : '1px solid var(--color-border)',
                    borderLeft:
                      item.status === 'active'
                        ? '5px solid var(--color-primary)'
                        : item.status === 'acknowledged'
                        ? '5px solid var(--color-warning)'
                        : '5px solid var(--color-success)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-text)' }}>
                      {item.user_name || 'Guard'}
                    </span>
                    {getStatusBadge(item.status)}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--color-text-muted)' }}>
                    <MapPin size={13} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                    <span>{item.branch_name}</span>
                  </div>

                  {item.user_phone && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--color-text)' }}>
                      <Phone size={12} style={{ color: 'var(--color-success)', flexShrink: 0 }} />
                      <span style={{ fontWeight: 600 }}>{item.user_phone}</span>
                    </div>
                  )}

                  {hasGuardUpdate && (
                    <div
                      style={{
                        padding: '4px 8px',
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: 'var(--color-warning-bg)',
                        color: 'var(--color-warning)',
                        fontSize: '11px',
                        fontWeight: 600,
                      }}
                    >
                      ⚠️ Guard: "{item.guard_note}"
                    </div>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      fontSize: '11px',
                      color: 'var(--color-text-dim)',
                      marginTop: '4px',
                      paddingTop: '6px',
                      borderTop: '1px solid var(--color-border)',
                    }}
                  >
                    <span title={formatUtcTooltip(item.server_time)}>
                      Triggered: {formatTimeInZone(item.server_time, extractBranchTimeZone(item), { includeSeconds: true })}
                    </span>
                    <span title={formatUtcTooltip(item.server_time)}>
                      {formatDateInZone(item.server_time, extractBranchTimeZone(item))}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* RIGHT COLUMN: DETAIL VIEW WITH MAP, PHONE, HISTORY & ACTIONS */}
        <div>
          {isDetailLoading ? (
            <Card title="Incident Details">
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                Loading incident details...
              </div>
            </Card>
          ) : !currentAlert ? (
            <Card title="Incident Details">
              <div style={{ padding: '60px 20px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                Select an SOS incident from the left list to inspect details, map location, and history.
              </div>
            </Card>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Alert Header & Status Ribbon */}
              <div
                style={{
                  borderRadius: '16px',
                  padding: '20px 24px',
                  backgroundColor: 'var(--color-surface)',
                  border:
                    currentAlert.status === 'active'
                      ? '2px solid var(--color-primary)'
                      : '1px solid var(--color-border)',
                  boxShadow:
                    currentAlert.status === 'active'
                      ? '0 0 20px rgba(235, 5, 5, 0.3)'
                      : 'var(--shadow-md)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div
                      style={{
                        width: '42px',
                        height: '42px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--color-bg-darker)',
                        border: '1px solid var(--color-border)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--color-text)',
                      }}
                    >
                      <UserIcon size={20} />
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <h2 style={{ fontSize: '18px', fontWeight: 800, margin: 0, color: 'var(--color-text)' }}>
                          {currentAlert.user_name || 'Security Guard'}
                        </h2>
                        {getStatusBadge(currentAlert.status)}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                        {currentAlert.user_email || 'No email registered'}
                      </div>
                    </div>
                  </div>

                  {/* Prominent Guard Phone Number Call Box */}
                  {currentAlert.user_phone ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 14px',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--color-bg-darker)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <a
                        href={`tel:${currentAlert.user_phone}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          color: 'var(--color-success)',
                          textDecoration: 'none',
                          fontSize: '14px',
                          fontWeight: 700,
                        }}
                        title="Click to place phone call"
                      >
                        <Phone size={16} />
                        <span>{currentAlert.user_phone}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyPhone(currentAlert.user_phone!)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: copiedPhone ? 'var(--color-success)' : 'var(--color-text-muted)',
                          cursor: 'pointer',
                          padding: '4px',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                        title="Copy phone number"
                      >
                        {copiedPhone ? <Check size={14} /> : <Copy size={14} />}
                      </button>
                    </div>
                  ) : (
                    <div style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                      No phone number on guard profile
                    </div>
                  )}
                </div>

                {/* Guard Safety Notice if guard posted safe or false alarm */}
                {currentAlert.guard_note && (
                  <div
                    style={{
                      padding: '12px 16px',
                      borderRadius: 'var(--radius-md)',
                      backgroundColor: 'var(--color-warning-bg)',
                      border: '1px solid var(--color-warning)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-warning)', fontWeight: 700, fontSize: '13px' }}>
                      <AlertTriangle size={16} />
                      <span>Guard Safety Update Received</span>
                    </div>
                    <div style={{ fontSize: '13px', color: 'var(--color-text)' }}>
                      "{currentAlert.guard_note}"
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--color-warning)', opacity: 0.9 }}>
                      Note: Only a manager can formally resolve and close this alert.
                    </div>
                  </div>
                )}

                {/* Key metadata grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: '12px',
                    padding: '12px 16px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--color-bg-darker)',
                    border: '1px solid var(--color-border)',
                    fontSize: '12px',
                  }}
                >
                  <div>
                    <div style={{ color: 'var(--color-text-muted)' }}>Branch Location:</div>
                    <strong style={{ color: 'var(--color-text)' }}>{currentAlert.branch_name}</strong>
                  </div>
                  <div>
                    <div style={{ color: 'var(--color-text-muted)' }}>Assigned Shift:</div>
                    <strong style={{ color: 'var(--color-text)' }}>{currentAlert.shift_name || 'Unassigned / Patrol'}</strong>
                  </div>
                  <div>
                    <div style={{ color: 'var(--color-text-muted)' }}>Device Time (Guard):</div>
                    <strong style={{ color: 'var(--color-text)' }} title={formatUtcTooltip(currentAlert.device_time)}>
                      {formatDateTimeInZone(currentAlert.device_time, extractBranchTimeZone(currentAlert), { includeSeconds: true })}
                    </strong>
                  </div>
                  <div>
                    <div style={{ color: 'var(--color-text-muted)' }}>Server Log Time:</div>
                    <strong style={{ color: 'var(--color-text)' }} title={formatUtcTooltip(currentAlert.server_time)}>
                      {formatDateTimeInZone(currentAlert.server_time, extractBranchTimeZone(currentAlert), { includeSeconds: true })}
                    </strong>
                  </div>
                </div>

                {/* ACTION BUTTONS BAR */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    paddingTop: '8px',
                    borderTop: '1px solid var(--color-border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    {currentAlert.status === 'active' && (
                      <Button
                        variant="primary"
                        onClick={() => setAckModalAlert(currentAlert)}
                        leftIcon={<CheckCircle2 size={16} />}
                      >
                        Acknowledge Alert
                      </Button>
                    )}

                    {currentAlert.status !== 'resolved' && (
                      <Button
                        variant="primary"
                        onClick={() => setResolveModalAlert(currentAlert)}
                        leftIcon={<ShieldCheck size={16} />}
                      >
                        Resolve with Action Note
                      </Button>
                    )}

                    <Button
                      variant="ghost"
                      onClick={() => setNoteModalAlert(currentAlert)}
                      leftIcon={<MessageSquarePlus size={15} />}
                    >
                      Add Note
                    </Button>
                  </div>

                  {currentAlert.status === 'resolved' && (
                    <div
                      style={{
                        padding: '6px 14px',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: 'var(--color-success-bg)',
                        color: 'var(--color-success)',
                        border: '1px solid var(--color-success)',
                        fontSize: '12px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <ShieldCheck size={16} />
                      <span>Alert Formally Closed & Resolved</span>
                    </div>
                  )}
                </div>
              </div>

              {/* MAP COMPONENT */}
              <Card title="Guard Geolocation & Incident Site">
                <SOSMap alert={currentAlert} height="340px" />
              </Card>

              {/* STEP-BY-STEP AUDIT HISTORY TIMELINE */}
              <Card
                title="Incident Step-by-Step History"
                subtitle="Full audit trail of guard actions, manager acknowledgements, and notes"
              >
                {!currentAlert.history || currentAlert.history.length === 0 ? (
                  <div style={{ padding: '20px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                    No timeline steps recorded yet.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', position: 'relative' }}>
                    {/* Vertical timeline rule */}
                    <div
                      style={{
                        position: 'absolute',
                        top: '12px',
                        bottom: '12px',
                        left: '15px',
                        width: '2px',
                        backgroundColor: 'var(--color-border)',
                      }}
                    />

                    {currentAlert.history.map((step, idx) => {
                      const isTrigger = step.action === 'TRIGGERED';
                      const isAck = step.action === 'ACKNOWLEDGED';
                      const isResolve = step.action === 'RESOLVED';
                      const isGuardUpdate =
                        step.action === 'GUARD_MARKED_SAFE' ||
                        step.action === 'GUARD_MARKED_FALSE_ALARM';

                      let dotColor = 'var(--color-border)';
                      if (isTrigger) dotColor = 'var(--color-primary)';
                      else if (isAck) dotColor = 'var(--color-warning)';
                      else if (isResolve) dotColor = 'var(--color-success)';
                      else if (isGuardUpdate) dotColor = 'var(--color-info)';

                      return (
                        <div
                          key={step.id || idx}
                          style={{
                            display: 'flex',
                            gap: '16px',
                            position: 'relative',
                            zIndex: 1,
                          }}
                        >
                          {/* Step dot */}
                          <div
                            style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '50%',
                              backgroundColor: 'var(--color-surface)',
                              border: `3px solid ${dotColor}`,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <History size={14} style={{ color: dotColor }} />
                          </div>

                          {/* Step content card */}
                          <div
                            style={{
                              flex: 1,
                              padding: '12px 16px',
                              borderRadius: 'var(--radius-md)',
                              backgroundColor: 'var(--color-bg-darker)',
                              border: '1px solid var(--color-border)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <span style={{ fontSize: '13px', fontWeight: 700, color: dotColor }}>
                                {step.action.replace(/_/g, ' ')}
                              </span>
                              <span style={{ fontSize: '11px', color: 'var(--color-text-dim)' }} title={formatUtcTooltip(step.created_at)}>
                                {formatDateTimeInZone(step.created_at, extractBranchTimeZone(currentAlert), { includeSeconds: true })}
                              </span>
                            </div>

                            <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                              Performed by: <strong style={{ color: 'var(--color-text)' }}>{step.performed_by_name || 'User'}</strong> ({step.role})
                            </div>

                            {step.note && (
                              <div
                                style={{
                                  marginTop: '4px',
                                  padding: '8px 12px',
                                  borderRadius: 'var(--radius-sm)',
                                  backgroundColor: 'var(--color-surface)',
                                  fontSize: '12px',
                                  color: 'var(--color-text)',
                                  borderLeft: `3px solid ${dotColor}`,
                                }}
                              >
                                {step.note}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      </div>

      {/* Acknowledge Modal */}
      <AcknowledgeModal
        isOpen={Boolean(ackModalAlert)}
        onClose={() => setAckModalAlert(null)}
        alert={ackModalAlert}
        onAcknowledge={async (id, note) => {
          await ackMutation.mutateAsync({ id, note });
        }}
      />

      {/* Resolve Modal */}
      <ResolveSosModal
        isOpen={Boolean(resolveModalAlert)}
        onClose={() => setResolveModalAlert(null)}
        alert={resolveModalAlert}
        onResolve={async (id, note) => {
          await resolveMutation.mutateAsync({ id, note });
        }}
      />

      {/* Add Note Modal */}
      <AddNoteModal
        isOpen={Boolean(noteModalAlert)}
        onClose={() => setNoteModalAlert(null)}
        alert={noteModalAlert}
        onAddNote={async (id, note) => {
          await addNoteMutation.mutateAsync({ id, note });
        }}
      />
    </div>
  );
};
