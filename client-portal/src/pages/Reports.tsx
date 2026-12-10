import React, { useState, useEffect } from 'react';
import { FileText, Calendar, History, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { clientApi } from '../api/client';
import { ClientAccessLogItem } from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Table, Column } from '../components/common/Table';
import { ErrorBanner } from '../components/common/ErrorBanner';

export const Reports: React.FC = () => {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  });

  const [downloadingFormat, setDownloadingFormat] = useState<'pdf' | 'excel' | null>(null);
  const [accessLogs, setAccessLogs] = useState<ClientAccessLogItem[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Generate options for last 12 months (anchor on day 1 to avoid 29th-31st month-rollover bug)
  const monthOptions = Array.from({ length: 12 }).map((_, i) => {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    return { value, label };
  });

  const formatActionLabel = (action: string) => {
    switch ((action || '').toUpperCase()) {
      case 'LOGIN':
        return 'Portal Sign-In';
      case 'REPORT_DOWNLOAD_PDF':
        return 'Monthly PDF Report';
      case 'REPORT_DOWNLOAD_EXCEL':
        return 'Monthly Excel Report';
      case 'INCIDENT_PDF_DOWNLOAD':
        return 'Incident PDF Report';
      default:
        return (action || 'Activity').replace(/_/g, ' ');
    }
  };

  const formatDetails = (details: any) => {
    if (!details) return '—';
    if (typeof details === 'string') return details;
    if (typeof details === 'object') {
      const parts: string[] = [];
      if (details.period) parts.push(`Period: ${details.period}`);
      if (details.incidentNumber) parts.push(`Incident: #${details.incidentNumber}`);
      if (details.email) parts.push(`Account: ${details.email}`);
      if (details.method) parts.push(`Method: ${details.method}`);
      if (parts.length > 0) return parts.join(' • ');
      return JSON.stringify(details);
    }
    return String(details);
  };

  const loadLogs = async () => {
    setLoadingLogs(true);
    try {
      const res = await clientApi.getAccessLogs();
      setAccessLogs(Array.isArray(res) ? res : []);
    } catch (err: any) {
      setError((prev) => prev || err.message || 'Could not load portal activity history.');
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handleDownload = async (format: 'pdf' | 'excel') => {
    setDownloadingFormat(format);
    setError(null);
    try {
      const blob = await clientApi.downloadMonthlyReport(selectedMonth, format);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const extension = format === 'pdf' ? 'pdf' : 'xlsx';
      a.download = `RSG-Executive-Report-${selectedMonth}.${extension}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      // Refresh download history
      setTimeout(loadLogs, 1000);
    } catch (err: any) {
      setError(err.message || `Failed to download ${format.toUpperCase()} report.`);
    } finally {
      setDownloadingFormat(null);
    }
  };

  const logColumns: Column<ClientAccessLogItem>[] = [
    {
      key: 'created_at',
      header: 'Timestamp',
      render: (item) => {
        const d = new Date(item.created_at);
        return (
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {isNaN(d.getTime()) ? item.created_at : d.toLocaleString([], { dateStyle: 'short', timeStyle: 'medium' })}
          </span>
        );
      },
    },
    {
      key: 'action',
      header: 'Event / Action',
      render: (item) => (
        <span
          style={{
            padding: '0.2rem 0.5rem',
            backgroundColor: 'var(--color-bg-darker)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-sm)',
            fontSize: '0.75rem',
            fontWeight: 600,
            color: 'var(--color-text)',
          }}
        >
          {formatActionLabel(item.action)}
        </span>
      ),
    },
    {
      key: 'ip_address',
      header: 'IP Address',
      render: (item) => (
        <span style={{ color: 'var(--color-text-muted)', fontFamily: 'monospace' }}>
          {item.ip_address || '—'}
        </span>
      ),
    },
    {
      key: 'details',
      header: 'Details',
      render: (item) => {
        if (!item.details) return <span style={{ color: 'var(--color-text-dim)' }}>—</span>;
        return <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>{formatDetails(item.details)}</span>;
      },
    },
  ];

  return (
    <div>
      <div style={{ marginBottom: '1.5rem' }}>
        <h1
          style={{
            fontSize: '1.625rem',
            fontWeight: 800,
            color: 'var(--color-text)',
            margin: '0 0 0.25rem 0',
          }}
        >
          Executive Summary Reports
        </h1>
        <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
          Download consolidated operational and attendance reports in PDF and Excel formats.
        </p>
      </div>

      {error && <ErrorBanner message={error} type="error" onDismiss={() => setError(null)} />}

      {/* Download Card */}
      <Card style={{ marginBottom: '2rem' }}>
        <div style={{ maxWidth: '640px' }}>
          <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.125rem', fontWeight: 700, color: 'var(--color-text)' }}>
            Select Billing & Reporting Period
          </h3>
          <p style={{ margin: '0 0 1.25rem 0', fontSize: '0.875rem', color: 'var(--color-text-muted)', lineHeight: 1.5 }}>
            Each report includes total guard hours delivered, patrol completion rates, on-site attendance breakdowns, and verified security logs for all assigned premises.
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: '220px' }}>
              <Calendar size={18} color="var(--color-text-muted)" />
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.625rem 0.875rem',
                  backgroundColor: 'var(--color-input-bg)',
                  color: 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '0.875rem',
                  outline: 'none',
                }}
              >
                {monthOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <Button
              variant="primary"
              onClick={() => handleDownload('pdf')}
              loading={downloadingFormat === 'pdf'}
              icon={<FileText size={16} />}
            >
              Download PDF Report
            </Button>

            <Button
              variant="secondary"
              onClick={() => handleDownload('excel')}
              loading={downloadingFormat === 'excel'}
              icon={<FileSpreadsheet size={16} />}
            >
              Download Excel Spreadsheet
            </Button>
          </div>

          <div style={{ fontSize: '0.75rem', color: 'var(--color-text-dim)' }}>
            Note: All download events are audited and permanently logged in your company access log.
          </div>
        </div>
      </Card>

      {/* Access and Download Log */}
      <Card padded={false}>
        <div
          style={{
            padding: '1.25rem 1.25rem 0.75rem 1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <History size={18} color="var(--color-text-muted)" />
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--color-text)' }}>
              Portal Activity & Report Access History
            </h3>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={loadLogs}
            loading={loadingLogs}
            icon={<RefreshCw size={14} className={loadingLogs ? 'spin' : ''} />}
          >
            Refresh
          </Button>
        </div>

        <Table
          columns={logColumns}
          data={accessLogs}
          keyExtractor={(item) => item.id}
          isLoading={loadingLogs}
          emptyMessage="No activity history recorded yet."
        />
      </Card>
    </div>
  );
};
