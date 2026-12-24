import React, { useState, useEffect } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { api } from '../../../api/client';
import { Button } from '../../../components/common/Button';
import { occurrenceBookApi } from '../api';
import type {
  OccurrenceEntry,
  OccurrenceHandover,
  OccurrenceEntryType,
  OccurrenceHandoverTemplate,
  OccurrenceConfig,
} from '../types';
import { CreateEntryModal } from '../components/CreateEntryModal';
import { EntryDetailModal } from '../components/EntryDetailModal';
import { CorrectionModal } from '../components/CorrectionModal';
import { CreateHandoverModal } from '../components/CreateHandoverModal';
import { HandoverDetailModal } from '../components/HandoverDetailModal';
import { SettingsTab } from '../components/SettingsTab';
import {
  extractBranchTimeZone,
  formatDateTimeInZone,
  formatTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';
import {
  BookOpen,
  Calendar,
  Building2,
  FileDown,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  AlertTriangle,
  History,
  FileText,
  Eye,
  EyeOff,
  Edit3,
} from 'lucide-react';

export const OccurrenceBookPage: React.FC = () => {
  const { user } = useAuth();
  const isManager = user?.role === 'admin' || user?.role === 'manager';

  // Navigation tab
  const [activeTab, setActiveTab] = useState<'entries' | 'handovers' | 'settings'>('entries');

  // Branch & Date selection (empty = All Branches / All Dates)
  const [branches, setBranches] = useState<{ id: string; name: string; timeZone?: string | null; timezone?: string | null }[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>('');

  // Occurrence Log state
  const [entries, setEntries] = useState<OccurrenceEntry[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [entriesTotal, setEntriesTotal] = useState(0);
  const [typeFilter, setTypeFilter] = useState('all');
  const [authorFilter, setAuthorFilter] = useState('');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [page, setPage] = useState(1);

  // Handovers state
  const [handovers, setHandovers] = useState<OccurrenceHandover[]>([]);
  const [handoversLoading, setHandoversLoading] = useState(false);
  const [handoversTotal, setHandoversTotal] = useState(0);
  const [handoverStatusFilter, setHandoverStatusFilter] = useState('all');

  // Metadata / Settings state
  const [entryTypes, setEntryTypes] = useState<OccurrenceEntryType[]>([]);
  const [handoverTemplates, setHandoverTemplates] = useState<OccurrenceHandoverTemplate[]>([]);
  const [config, setConfig] = useState<OccurrenceConfig>({ handover_ack_timeout_minutes: 60 });

  // Modals state
  const [createEntryOpen, setCreateEntryOpen] = useState(false);
  const [detailEntry, setDetailEntry] = useState<OccurrenceEntry | null>(null);
  const [correctionEntry, setCorrectionEntry] = useState<OccurrenceEntry | null>(null);
  const [createHandoverOpen, setCreateHandoverOpen] = useState(false);
  const [detailHandover, setDetailHandover] = useState<OccurrenceHandover | null>(null);

  // PDF download state
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Load branches on mount
  useEffect(() => {
    const loadBranches = async () => {
      try {
        const res = await api.getBranches({ page: 1, limit: 100 });
        const firstItems = Array.isArray(res)
          ? res
          : res?.items || res?.branches || res?.data || [];
        const totalPages = Math.min(10, Math.max(1, Number(res?.pagination?.totalPages ?? 1)));
        if (totalPages > 1) {
          const rest = await Promise.all(
            Array.from({ length: totalPages - 1 }, (_, i) =>
              api
                .getBranches({ page: i + 2, limit: 100 })
                .then((r) => (Array.isArray(r) ? r : r?.items || r?.branches || r?.data || []))
            )
          );
          const seen = new Set<string>();
          const merged = [firstItems, ...rest].flat().filter((b: any) => {
            if (!b?.id || seen.has(b.id)) return false;
            seen.add(b.id);
            return true;
          });
          setBranches(merged);
        } else {
          setBranches(firstItems);
        }
      } catch (err: any) {
        setActionError('Failed to load branches');
      }
    };
    loadBranches();
  }, []);

  // Load entry types, templates, and config
  const loadMetadata = async () => {
    try {
      const [types, templates, cfg] = await Promise.all([
        occurrenceBookApi.getEntryTypes(),
        occurrenceBookApi.getHandoverTemplates(),
        occurrenceBookApi.getConfig(),
      ]);
      setEntryTypes(types);
      setHandoverTemplates(templates);
      setConfig(cfg);
    } catch {
      // Best-effort
    }
  };

  useEffect(() => {
    loadMetadata();
  }, []);

  // Fetch entries
  const fetchEntries = async () => {
    try {
      setEntriesLoading(true);
      setActionError(null);
      const res = await occurrenceBookApi.getEntries({
        branch_id: selectedBranchId || undefined,
        date: selectedDate || undefined,
        type: typeFilter !== 'all' ? typeFilter : undefined,
        author_id: authorFilter || undefined,
        search: searchKeyword.trim() || undefined,
        include_hidden: true,
        page,
        limit: 50,
      });
      setEntries(res.entries || []);
      setEntriesTotal(res.total || 0);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to fetch occurrence entries');
    } finally {
      setEntriesLoading(false);
    }
  };

  // Fetch handovers
  const fetchHandovers = async () => {
    try {
      setHandoversLoading(true);
      setActionError(null);
      const res = await occurrenceBookApi.getHandovers({
        branch_id: selectedBranchId || undefined,
        date: selectedDate || undefined,
        status: handoverStatusFilter !== 'all' ? handoverStatusFilter : undefined,
        limit: 50,
      });
      setHandovers(res.handovers || []);
      setHandoversTotal(res.total || 0);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to fetch shift handovers');
    } finally {
      setHandoversLoading(false);
    }
  };

  useEffect(() => {
    fetchEntries();
  }, [selectedBranchId, selectedDate, typeFilter, authorFilter, searchKeyword, page]);

  useEffect(() => {
    fetchHandovers();
  }, [selectedBranchId, selectedDate, handoverStatusFilter]);

  // Download Daily Report PDF
  const handleDownloadPdf = async () => {
    if (!selectedBranchId || !selectedDate) {
      setActionError('Please select a specific Branch and Date to download the Daily Report PDF.');
      return;
    }
    const branch = branches.find((b) => b.id === selectedBranchId);
    const branchName = branch ? branch.name : 'Branch';

    try {
      setIsDownloadingPdf(true);
      setActionError(null);
      await occurrenceBookApi.downloadDailyReport(selectedBranchId, selectedDate, branchName);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to generate PDF report');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  // Toggle Visibility handler
  const handleToggleVisibility = async (entryId: string, isHidden: boolean) => {
    try {
      const updated = await occurrenceBookApi.toggleReportVisibility(entryId, isHidden);
      setEntries((prev) => prev.map((e) => (e.id === entryId ? updated : e)));
      if (detailEntry && detailEntry.id === entryId) {
        setDetailEntry(updated);
      }
    } catch (err: any) {
      alert(err?.message || 'Failed to update visibility');
    }
  };

  // Handle Correction submit
  const handleCorrectionSubmit = async (entryId: string, fd: FormData) => {
    const updated = await occurrenceBookApi.createCorrection(entryId, fd);
    setEntries((prev) => prev.map((e) => (e.id === entryId ? updated : e)));
    fetchEntries();
  };

  // Handle Acknowledge handover
  const handleAcknowledgeHandover = async (id: string, notes?: string) => {
    const updated = await occurrenceBookApi.acknowledgeHandover(id, notes);
    setHandovers((prev) => prev.map((h) => (h.id === id ? updated : h)));
    fetchHandovers();
  };

  const selectedBranch = branches.find((b) => b.id === selectedBranchId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Top Header Card */}
      <div
        style={{
          backgroundColor: 'var(--color-surface)',
          padding: '20px',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--color-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
              }}
            >
              <BookOpen size={22} />
            </div>
            <div>
              <h1 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--color-text)', margin: 0 }}>
                Daily Occurrence Book (DOB)
              </h1>
              <p style={{ fontSize: '13px', color: 'var(--color-text-muted)', margin: '2px 0 0 0' }}>
                Immutable site activity logs, shift handovers, and compliance records
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <Button
              variant="outline"
              onClick={handleDownloadPdf}
              isLoading={isDownloadingPdf}
              disabled={!selectedBranchId || !selectedDate}
              title={!selectedBranchId || !selectedDate ? 'Select a branch and date to download PDF' : undefined}
            >
              <FileDown size={16} style={{ marginRight: '6px' }} />
              Download Daily Report (PDF)
            </Button>

            <Button variant="primary" onClick={() => setCreateEntryOpen(true)}>
              <Plus size={16} style={{ marginRight: '6px' }} />
              Log Occurrence Entry
            </Button>
          </div>
        </div>

        {/* Global Selectors: Branch & Date */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            flexWrap: 'wrap',
            paddingTop: '14px',
            borderTop: '1px solid var(--color-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Building2 size={16} style={{ color: 'var(--color-text-muted)' }} />
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>Branch / Site:</label>
            <select
              value={selectedBranchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value);
                setPage(1);
              }}
              style={{
                padding: '7px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
                minWidth: '200px',
              }}
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Calendar size={16} style={{ color: 'var(--color-text-muted)' }} />
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text)' }}>Date:</label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                setPage(1);
              }}
              style={{
                padding: '6px 12px',
                backgroundColor: 'var(--color-input-bg)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--color-text)',
                outline: 'none',
              }}
            />
            {selectedDate ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedDate('');
                  setPage(1);
                }}
              >
                All Dates
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedDate(new Date().toISOString().substring(0, 10));
                  setPage(1);
                }}
              >
                Today
              </Button>
            )}
          </div>

          <div style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--color-text-muted)' }}>
            Viewing:{' '}
            <strong style={{ color: 'var(--color-text)' }}>
              {selectedBranch ? selectedBranch.name : 'All Branches'}
            </strong>{' '}
            • {selectedDate || 'All Dates'}
          </div>
        </div>
      </div>

      {actionError && (
        <div
          style={{
            padding: '12px 16px',
            backgroundColor: 'var(--color-danger-bg)',
            border: '1px solid var(--color-danger)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--color-danger)',
            fontSize: '13px',
          }}
        >
          {actionError}
        </div>
      )}

      {/* Tabs Bar */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          borderBottom: '1px solid var(--color-border)',
          paddingBottom: '2px',
        }}
      >
        <button
          onClick={() => setActiveTab('entries')}
          style={{
            padding: '10px 18px',
            borderRadius: 'var(--radius-md) var(--radius-md) 0 0',
            fontWeight: 600,
            fontSize: '14px',
            cursor: 'pointer',
            border: 'none',
            backgroundColor: activeTab === 'entries' ? 'var(--color-surface)' : 'transparent',
            color: activeTab === 'entries' ? 'var(--color-primary)' : 'var(--color-text-muted)',
            borderBottom: activeTab === 'entries' ? '2px solid var(--color-primary)' : 'none',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <BookOpen size={16} />
          <span>Occurrence Log ({entriesTotal})</span>
        </button>

        <button
          onClick={() => setActiveTab('handovers')}
          style={{
            padding: '10px 18px',
            borderRadius: 'var(--radius-md) var(--radius-md) 0 0',
            fontWeight: 600,
            fontSize: '14px',
            cursor: 'pointer',
            border: 'none',
            backgroundColor: activeTab === 'handovers' ? 'var(--color-surface)' : 'transparent',
            color: activeTab === 'handovers' ? 'var(--color-primary)' : 'var(--color-text-muted)',
            borderBottom: activeTab === 'handovers' ? '2px solid var(--color-primary)' : 'none',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <Clock size={16} />
          <span>Shift Handover ({handoversTotal})</span>
        </button>

        {isManager && (
          <button
            onClick={() => setActiveTab('settings')}
            style={{
              padding: '10px 18px',
              borderRadius: 'var(--radius-md) var(--radius-md) 0 0',
              fontWeight: 600,
              fontSize: '14px',
              cursor: 'pointer',
              border: 'none',
              backgroundColor: activeTab === 'settings' ? 'var(--color-surface)' : 'transparent',
              color: activeTab === 'settings' ? 'var(--color-primary)' : 'var(--color-text-muted)',
              borderBottom: activeTab === 'settings' ? '2px solid var(--color-primary)' : 'none',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Filter size={16} />
            <span>Settings</span>
          </button>
        )}
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* TAB 1: OCCURRENCE LOG                                         */}
      {/* ───────────────────────────────────────────────────────────── */}
      {activeTab === 'entries' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Filters Bar */}
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              padding: '14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            {/* Search Input */}
            <div style={{ position: 'relative', flex: 1, minWidth: '220px' }}>
              <Search
                size={16}
                style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--color-text-muted)' }}
              />
              <input
                type="text"
                placeholder="Search narrative description or ref #..."
                value={searchKeyword}
                onChange={(e) => {
                  setSearchKeyword(e.target.value);
                  setPage(1);
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px 8px 34px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--color-text)',
                  outline: 'none',
                  fontSize: '13px',
                }}
              />
            </div>

            {/* Type Filter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <label style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>Type:</label>
              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(1);
                }}
                style={{
                  padding: '7px 12px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--color-text)',
                  outline: 'none',
                  fontSize: '13px',
                }}
              >
                <option value="all">All Event Types</option>
                {entryTypes.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Entries Table */}
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)',
              overflow: 'hidden',
            }}
          >
            {entriesLoading ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                Loading occurrence entries...
              </div>
            ) : entries.length === 0 ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                <BookOpen size={36} style={{ marginBottom: '8px', opacity: 0.4 }} />
                <p style={{ margin: 0 }}>No occurrence log entries recorded for this date and branch.</p>
                <Button
                  variant="outline"
                  size="sm"
                  style={{ marginTop: '12px' }}
                  onClick={() => setCreateEntryOpen(true)}
                >
                  <Plus size={14} style={{ marginRight: '4px' }} />
                  Log First Entry
                </Button>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}>
                      <th style={{ padding: '12px 16px' }}>Time (Branch Time)</th>
                      <th style={{ padding: '12px 16px' }}>Branch</th>
                      <th style={{ padding: '12px 16px' }}>Ref #</th>
                      <th style={{ padding: '12px 16px' }}>Type</th>
                      <th style={{ padding: '12px 16px' }}>Narrative</th>
                      <th style={{ padding: '12px 16px' }}>Officer</th>
                      <th style={{ padding: '12px 16px' }}>Version</th>
                      <th style={{ padding: '12px 16px' }}>PDF Status</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => {
                      const entryTz = extractBranchTimeZone(entry);
                      const timeStr = formatDateTimeInZone(entry.time_of_event, entryTz, {
                        includeYear: false,
                      });
                      return (
                        <tr
                          key={entry.id}
                          style={{
                            borderBottom: '1px solid var(--color-border)',
                            cursor: 'pointer',
                            backgroundColor: 'transparent',
                          }}
                          onClick={() => setDetailEntry(entry)}
                        >
                          <td
                            style={{ padding: '14px 16px', fontWeight: 600, color: 'var(--color-primary)', whiteSpace: 'nowrap' }}
                            title={formatUtcTooltip(entry.time_of_event)}
                          >
                            {timeStr}
                          </td>
                          <td style={{ padding: '14px 16px', color: 'var(--color-text-muted)' }}>
                            {entry.branch_name || '—'}
                          </td>
                          <td style={{ padding: '14px 16px', fontFamily: 'monospace', color: 'var(--color-text-dim)' }}>
                            {entry.entry_number}
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            <span
                              style={{
                                padding: '3px 8px',
                                borderRadius: 'var(--radius-full)',
                                backgroundColor: 'var(--color-primary-muted)',
                                color: 'var(--color-text)',
                                fontSize: '11px',
                                fontWeight: 600,
                                textTransform: 'capitalize',
                                border: '1px solid var(--color-primary-border)',
                              }}
                            >
                              {entry.type.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td style={{ padding: '14px 16px', maxWidth: '340px' }}>
                            <div
                              style={{
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                color: 'var(--color-text)',
                              }}
                            >
                              {entry.narrative}
                            </div>
                            {entry.attachments && entry.attachments.length > 0 && (
                              <span style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                                📎 {entry.attachments.length} attachment{entry.attachments.length > 1 ? 's' : ''}
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '14px 16px', color: 'var(--color-text)' }}>
                            {entry.author_name || 'Guard'}
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            <span
                              style={{
                                padding: '2px 6px',
                                borderRadius: 'var(--radius-sm)',
                                fontSize: '11px',
                                fontWeight: 600,
                                backgroundColor: entry.version > 1 ? 'var(--color-warning-bg)' : 'var(--color-surface)',
                                color: entry.version > 1 ? 'var(--color-warning)' : 'var(--color-text-dim)',
                                border: '1px solid var(--color-border)',
                              }}
                            >
                              v{entry.version}
                            </span>
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            {entry.is_hidden_from_report ? (
                              <span style={{ color: 'var(--color-danger)', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                <EyeOff size={13} /> Hidden
                              </span>
                            ) : (
                              <span style={{ color: 'var(--color-success)', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                <Eye size={13} /> Included
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                            <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailEntry(entry);
                                }}
                              >
                                View
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCorrectionEntry(entry);
                                }}
                              >
                                <Edit3 size={13} style={{ marginRight: '4px' }} />
                                Correct
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* TAB 2: SHIFT HANDOVER                                         */}
      {/* ───────────────────────────────────────────────────────────── */}
      {activeTab === 'handovers' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              padding: '14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <label style={{ fontSize: '13px', color: 'var(--color-text-muted)' }}>Status Filter:</label>
              <select
                value={handoverStatusFilter}
                onChange={(e) => setHandoverStatusFilter(e.target.value)}
                style={{
                  padding: '7px 12px',
                  backgroundColor: 'var(--color-input-bg)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  color: 'var(--color-text)',
                  outline: 'none',
                  fontSize: '13px',
                }}
              >
                <option value="all">All Handovers</option>
                <option value="pending">Pending Acknowledgement</option>
                <option value="acknowledged">Acknowledged</option>
                <option value="overdue">Overdue / Alerted</option>
              </select>
            </div>

            <Button variant="primary" size="sm" onClick={() => setCreateHandoverOpen(true)}>
              <Plus size={16} style={{ marginRight: '6px' }} />
              Initiate Shift Handover
            </Button>
          </div>

          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)',
              overflow: 'hidden',
            }}
          >
            {handoversLoading ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                Loading shift handovers...
              </div>
            ) : handovers.length === 0 ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
                <Clock size={36} style={{ marginBottom: '8px', opacity: 0.4 }} />
                <p style={{ margin: 0 }}>No shift handovers logged for this date and branch.</p>
                <Button
                  variant="outline"
                  size="sm"
                  style={{ marginTop: '12px' }}
                  onClick={() => setCreateHandoverOpen(true)}
                >
                  <Plus size={14} style={{ marginRight: '4px' }} />
                  Initiate Handover
                </Button>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-text-muted)' }}>
                      <th style={{ padding: '12px 16px' }}>Handover #</th>
                      <th style={{ padding: '12px 16px' }}>Branch</th>
                      <th style={{ padding: '12px 16px' }}>Offgoing Officer</th>
                      <th style={{ padding: '12px 16px' }}>Acknowledged By</th>
                      <th style={{ padding: '12px 16px' }}>Checklist Status</th>
                      <th style={{ padding: '12px 16px' }}>Outstanding Actions</th>
                      <th style={{ padding: '12px 16px' }}>Deadline</th>
                      <th style={{ padding: '12px 16px' }}>Status</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {handovers.map((ho) => {
                      const completedCount = (ho.checklist || []).filter((c) => c.completed).length;
                      const totalChecklist = (ho.checklist || []).length;
                      const openActions = (ho.outstanding_actions || []).filter((a) => a.status === 'open').length;

                      const statusColor =
                        ho.status === 'acknowledged'
                          ? 'var(--color-success)'
                          : ho.status === 'overdue'
                          ? 'var(--color-danger)'
                          : 'var(--color-warning)';
                      const statusBg =
                        ho.status === 'acknowledged'
                          ? 'var(--color-success-bg)'
                          : ho.status === 'overdue'
                          ? 'var(--color-danger-bg)'
                          : 'var(--color-warning-bg)';

                      return (
                        <tr
                          key={ho.id}
                          style={{
                            borderBottom: '1px solid var(--color-border)',
                            cursor: 'pointer',
                          }}
                          onClick={() => setDetailHandover(ho)}
                        >
                          <td style={{ padding: '14px 16px', fontWeight: 600, color: 'var(--color-text)' }}>
                            {ho.handover_number}
                          </td>
                          <td style={{ padding: '14px 16px', color: 'var(--color-text-muted)' }}>
                            {ho.branch_name || '—'}
                          </td>
                          <td style={{ padding: '14px 16px', color: 'var(--color-text)' }}>
                            {ho.offgoing_guard_name || 'Guard'}
                          </td>
                          <td style={{ padding: '14px 16px', color: 'var(--color-text)' }}>
                            {ho.acknowledged_by_name || (
                              <span style={{ color: 'var(--color-text-dim)', fontStyle: 'italic' }}>
                                Awaiting acknowledgment
                              </span>
                            )}
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                              <CheckCircle2 size={14} style={{ color: 'var(--color-success)' }} />
                              {completedCount} / {totalChecklist} checked
                            </span>
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            {openActions > 0 ? (
                              <span
                                style={{
                                  padding: '2px 8px',
                                  borderRadius: 'var(--radius-full)',
                                  backgroundColor: 'var(--color-danger-bg)',
                                  color: 'var(--color-danger)',
                                  fontWeight: 600,
                                  fontSize: '11px',
                                }}
                              >
                                {openActions} Open Action{openActions > 1 ? 's' : ''}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--color-text-dim)', fontSize: '12px' }}>0 open</span>
                            )}
                          </td>
                          <td
                            style={{ padding: '14px 16px', color: 'var(--color-text-dim)', whiteSpace: 'nowrap' }}
                            title={formatUtcTooltip(ho.ack_deadline_at)}
                          >
                            {formatTimeInZone(ho.ack_deadline_at, extractBranchTimeZone(ho))}
                          </td>
                          <td style={{ padding: '14px 16px' }}>
                            <span
                              style={{
                                padding: '3px 8px',
                                borderRadius: 'var(--radius-full)',
                                fontSize: '11px',
                                fontWeight: 600,
                                backgroundColor: statusBg,
                                color: statusColor,
                                border: '1px solid var(--color-border)',
                                textTransform: 'uppercase',
                              }}
                            >
                              {ho.status}
                            </span>
                          </td>
                          <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetailHandover(ho);
                              }}
                            >
                              {ho.status === 'acknowledged' ? 'View' : 'Review & Sign'}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* TAB 3: SETTINGS                                               */}
      {/* ───────────────────────────────────────────────────────────── */}
      {activeTab === 'settings' && isManager && (
        <SettingsTab
          entryTypes={entryTypes}
          handoverTemplates={handoverTemplates}
          config={config}
          onRefresh={loadMetadata}
          onCreateType={async (p) => {
            await occurrenceBookApi.createEntryType(p);
          }}
          onUpdateType={async (id, p) => {
            await occurrenceBookApi.updateEntryType(id, p);
          }}
          onCreateTemplate={async (p) => {
            await occurrenceBookApi.createHandoverTemplate(p);
          }}
          onUpdateTemplate={async (id, p) => {
            await occurrenceBookApi.updateHandoverTemplate(id, p);
          }}
          onDeleteTemplate={async (id) => {
            await occurrenceBookApi.deleteHandoverTemplate(id);
          }}
          onUpdateConfig={async (p) => {
            await occurrenceBookApi.updateConfig(p);
            loadMetadata();
          }}
        />
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* MODALS                                                        */}
      {/* ───────────────────────────────────────────────────────────── */}

      {/* Create Entry Modal */}
      <CreateEntryModal
        isOpen={createEntryOpen}
        onClose={() => setCreateEntryOpen(false)}
        branches={branches}
        initialBranchId={selectedBranchId}
        entryTypes={entryTypes}
        onSubmit={async (fd) => {
          await occurrenceBookApi.createEntry(fd);
          fetchEntries();
        }}
      />

      {/* Entry Detail Modal */}
      <EntryDetailModal
        isOpen={Boolean(detailEntry)}
        onClose={() => setDetailEntry(null)}
        entry={detailEntry}
        isManager={isManager}
        onOpenCorrection={(entry) => setCorrectionEntry(entry)}
        onToggleVisibility={handleToggleVisibility}
      />

      {/* Correction Modal */}
      <CorrectionModal
        isOpen={Boolean(correctionEntry)}
        onClose={() => setCorrectionEntry(null)}
        entry={correctionEntry}
        entryTypes={entryTypes}
        onSubmit={handleCorrectionSubmit}
      />

      {/* Create Handover Modal */}
      <CreateHandoverModal
        isOpen={createHandoverOpen}
        onClose={() => setCreateHandoverOpen(false)}
        branches={branches}
        initialBranchId={selectedBranchId}
        checklistTemplates={handoverTemplates}
        defaultTimeoutMinutes={config.handover_ack_timeout_minutes}
        onSubmit={async (payload) => {
          await occurrenceBookApi.createHandover(payload);
          fetchHandovers();
        }}
      />

      {/* Handover Detail Modal */}
      <HandoverDetailModal
        isOpen={Boolean(detailHandover)}
        onClose={() => setDetailHandover(null)}
        handover={detailHandover}
        onAcknowledge={handleAcknowledgeHandover}
      />
    </div>
  );
};
