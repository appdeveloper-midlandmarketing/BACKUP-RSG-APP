import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MessageSquareText,
  Plus,
  Send,
  CheckCircle2,
  Clock,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { clientApi } from '../api/client';
import {
  ClientRequestItem,
  ClientBranchItem,
  ClientRequestType,
  ClientApprovedIncidentItem,
} from '../types';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Input } from '../components/common/Input';
import { Modal } from '../components/common/Modal';
import { Skeleton } from '../components/common/Skeleton';
import { ErrorBanner } from '../components/common/ErrorBanner';
import { EmptyState } from '../components/common/EmptyState';
import {
  buildBranchTimeZoneMap,
  formatDateTimeInZone,
  formatViewerLocalTooltip,
  getViewerTimeZone,
  resolveRecordTimeZone,
} from '../utils/timezone';

export const Requests: React.FC = () => {
  const [requests, setRequests] = useState<ClientRequestItem[]>([]);
  const [branches, setBranches] = useState<ClientBranchItem[]>([]);
  const [incidents, setIncidents] = useState<ClientApprovedIncidentItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New Request Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [formType, setFormType] = useState<ClientRequestType>('action_request');
  const [formBranchId, setFormBranchId] = useState<string>('');
  const [formIncidentId, setFormIncidentId] = useState<string>('');
  const [formTitle, setFormTitle] = useState<string>('');
  const [formMessage, setFormMessage] = useState<string>('');

  const loadData = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [reqResult, branchResult, incResult] = await Promise.allSettled([
        clientApi.getRequests(),
        clientApi.getBranches(),
        clientApi.getIncidents(),
      ]);
      if (reqResult.status === 'fulfilled') {
        setRequests(reqResult.value || []);
      } else {
        setError(reqResult.reason?.message || 'Failed to load requests and support inquiries.');
      }
      if (branchResult.status === 'fulfilled') {
        setBranches(branchResult.value || []);
      }
      if (incResult.status === 'fulfilled') {
        setIncidents(incResult.value || []);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const branchTzMap = useMemo(() => buildBranchTimeZoneMap(branches), [branches]);

  const getRequestTimeZone = (req: ClientRequestItem): string =>
    req.branch_id ? resolveRecordTimeZone(req, branchTzMap) : getViewerTimeZone();

  const filteredRequests =
    statusFilter === 'all' ? requests : requests.filter((r) => r.status === statusFilter);

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    if (!formTitle.trim() || !formMessage.trim()) {
      setModalError('Please enter both a title and details for your request.');
      return;
    }

    setSubmitting(true);
    try {
      await clientApi.createRequest({
        type: formType,
        title: formTitle.trim(),
        message: formMessage.trim(),
        branch_id: formBranchId || undefined,
        incident_id: formIncidentId || undefined,
      });

      // Reset form and close
      setFormTitle('');
      setFormMessage('');
      setFormBranchId('');
      setFormIncidentId('');
      setIsModalOpen(false);

      // Reload
      await loadData();
    } catch (err: any) {
      setModalError(err.message || 'Failed to submit request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'done':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.2rem 0.6rem',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.75rem',
              fontWeight: 700,
              backgroundColor: 'var(--color-success-bg)',
              color: 'var(--color-success)',
              border: '1px solid var(--color-border)',
            }}
          >
            <CheckCircle2 size={13} />
            Resolved
          </span>
        );
      case 'in_progress':
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.2rem 0.6rem',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.75rem',
              fontWeight: 700,
              backgroundColor: 'var(--color-info-bg)',
              color: 'var(--color-info)',
              border: '1px solid var(--color-border)',
            }}
          >
            <Clock size={13} />
            In Progress
          </span>
        );
      case 'open':
      default:
        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.25rem',
              padding: '0.2rem 0.6rem',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.75rem',
              fontWeight: 700,
              backgroundColor: 'var(--color-warning-bg)',
              color: 'var(--color-warning)',
              border: '1px solid var(--color-border)',
            }}
          >
            <AlertCircle size={13} />
            Pending Review
          </span>
        );
    }
  };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '1.5rem',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '1.625rem',
              fontWeight: 800,
              color: 'var(--color-text)',
              margin: '0 0 0.25rem 0',
            }}
          >
            Client Requests & Inquiries
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>
            Submit site directives or feedback directly to your security management team.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => loadData(true)}
            loading={refreshing}
            icon={<RefreshCw size={15} className={refreshing ? 'spin' : ''} />}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              setModalError(null);
              setIsModalOpen(true);
            }}
            icon={<Plus size={16} />}
          >
            Send New Request
          </Button>
        </div>
      </div>

      {requests.length > 0 && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          {[
            { value: 'all', label: `All (${requests.length})` },
            { value: 'open', label: `Pending (${requests.filter((r) => r.status === 'open').length})` },
            { value: 'in_progress', label: `In Progress (${requests.filter((r) => r.status === 'in_progress').length})` },
            { value: 'done', label: `Resolved (${requests.filter((r) => r.status === 'done').length})` },
          ].map((tab) => (
            <Button
              key={tab.value}
              variant={statusFilter === tab.value ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setStatusFilter(tab.value)}
            >
              {tab.label}
            </Button>
          ))}
        </div>
      )}

      {error && <ErrorBanner message={error} type="error" onDismiss={() => setError(null)} />}

      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <Skeleton height="120px" />
          <Skeleton height="120px" />
        </div>
      ) : filteredRequests.length === 0 ? (
        <Card>
          <EmptyState
            icon={<MessageSquareText size={40} />}
            title={requests.length === 0 ? 'No requests submitted yet' : 'No requests match this status'}
            description={
              requests.length === 0
                ? 'Have a question or request about a site or incident? Submit it here to notify your operations manager.'
                : 'Select another status tab to view your submitted requests.'
            }
            action={
              requests.length === 0 ? (
                <Button variant="primary" onClick={() => setIsModalOpen(true)} icon={<Plus size={16} />}>
                  Send First Request
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {filteredRequests.map((req) => (
            <Card key={req.id}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                  marginBottom: '0.75rem',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.375rem' }}>
                    <span
                      style={{
                        padding: '0.15rem 0.5rem',
                        borderRadius: 'var(--radius-sm)',
                        fontSize: '0.6875rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        backgroundColor:
                          req.type === 'action_request'
                            ? 'var(--color-primary-muted)'
                            : 'var(--color-info-bg)',
                        color:
                          req.type === 'action_request'
                            ? 'var(--color-primary)'
                            : 'var(--color-info)',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      {req.type === 'action_request' ? 'Action Request' : 'Comment / Feedback'}
                    </span>
                    {getStatusBadge(req.status)}
                  </div>

                  <h3
                    style={{
                      margin: 0,
                      fontSize: '1.0625rem',
                      fontWeight: 700,
                      color: 'var(--color-text)',
                    }}
                  >
                    {req.title}
                  </h3>
                </div>

                <div
                  style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}
                  title={formatViewerLocalTooltip(req.created_at)}
                >
                  Submitted: {formatDateTimeInZone(req.created_at, getRequestTimeZone(req), { includeYear: true })}
                </div>
              </div>

              {/* Message */}
              <div
                style={{
                  fontSize: '0.875rem',
                  color: 'var(--color-text)',
                  lineHeight: 1.5,
                  marginBottom: '1rem',
                  backgroundColor: 'var(--color-bg-darker)',
                  padding: '0.875rem 1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--color-border)',
                }}
              >
                {req.message}
              </div>

              {/* Related metadata */}
              <div
                style={{
                  display: 'flex',
                  gap: '1.5rem',
                  fontSize: '0.75rem',
                  color: 'var(--color-text-muted)',
                  marginBottom: req.reply ? '1rem' : 0,
                }}
              >
                {req.branch_name && (
                  <div>
                    Branch: <strong style={{ color: 'var(--color-text)' }}>{req.branch_name}</strong>
                  </div>
                )}
                {req.incident_number && (
                  <div>
                    Related Incident: <strong style={{ color: 'var(--color-primary)' }}>#{req.incident_number}</strong>
                  </div>
                )}
              </div>

              {/* Manager Response Box */}
              {req.reply && (
                <div
                  style={{
                    backgroundColor: 'var(--color-surface-hover)',
                    borderLeft: '4px solid var(--color-success)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.875rem 1rem',
                    fontSize: '0.875rem',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '0.375rem',
                    }}
                  >
                    <span style={{ fontWeight: 700, color: 'var(--color-success)', fontSize: '0.8125rem' }}>
                      Manager Response ({req.replied_by_name || 'Operations Desk'})
                    </span>
                    {req.replied_at && (
                      <span
                        style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}
                        title={formatViewerLocalTooltip(req.replied_at)}
                      >
                        {formatDateTimeInZone(req.replied_at, getRequestTimeZone(req), { includeYear: true })}
                      </span>
                    )}
                  </div>
                  <div style={{ color: 'var(--color-text)', lineHeight: 1.5 }}>{req.reply}</div>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* New Request Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Submit Request or Feedback"
        maxWidth="560px"
      >
        <form onSubmit={handleCreateRequest}>
          {modalError && (
            <ErrorBanner message={modalError} type="error" onDismiss={() => setModalError(null)} />
          )}

          {/* Type selector */}
          <div style={{ marginBottom: '1rem' }}>
            <label
              style={{
                display: 'block',
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: 'var(--color-text)',
                marginBottom: '0.375rem',
              }}
            >
              Request Category
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setFormType('action_request')}
                style={{
                  padding: '0.625rem',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor:
                    formType === 'action_request'
                      ? 'var(--color-primary-muted)'
                      : 'var(--color-bg-darker)',
                  border:
                    formType === 'action_request'
                      ? '2px solid var(--color-primary)'
                      : '1px solid var(--color-border)',
                  color:
                    formType === 'action_request'
                      ? 'var(--color-primary)'
                      : 'var(--color-text)',
                  fontWeight: 600,
                  fontSize: '0.8125rem',
                  cursor: 'pointer',
                }}
              >
                Action Request
              </button>
              <button
                type="button"
                onClick={() => setFormType('comment')}
                style={{
                  padding: '0.625rem',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor:
                    formType === 'comment'
                      ? 'var(--color-info-bg)'
                      : 'var(--color-bg-darker)',
                  border:
                    formType === 'comment'
                      ? '2px solid var(--color-info)'
                      : '1px solid var(--color-border)',
                  color:
                    formType === 'comment'
                      ? 'var(--color-info)'
                      : 'var(--color-text)',
                  fontWeight: 600,
                  fontSize: '0.8125rem',
                  cursor: 'pointer',
                }}
              >
                General Feedback
              </button>
            </div>
          </div>

          {/* Target Branch */}
          <div style={{ marginBottom: '1rem' }}>
            <label
              style={{
                display: 'block',
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: 'var(--color-text)',
                marginBottom: '0.375rem',
              }}
            >
              Related Branch (Optional)
            </label>
            <select
              value={formBranchId}
              onChange={(e) => setFormBranchId(e.target.value)}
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
              <option value="">All Branches / General</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {/* Target Incident (if any) */}
          {incidents.length > 0 && (
            <div style={{ marginBottom: '1rem' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.8125rem',
                  fontWeight: 600,
                  color: 'var(--color-text)',
                  marginBottom: '0.375rem',
                }}
              >
                Related Incident (Optional)
              </label>
              <select
                value={formIncidentId}
                onChange={(e) => setFormIncidentId(e.target.value)}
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
                <option value="">No specific incident</option>
                {incidents.map((i) => (
                  <option key={i.id} value={i.id}>
                    #{i.incident_number} - {i.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <Input
            label="Request Title"
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
            placeholder="e.g. Additional weekend guard coverage requested"
            required
          />

          <div style={{ marginBottom: '1.25rem' }}>
            <label
              style={{
                display: 'block',
                fontSize: '0.8125rem',
                fontWeight: 600,
                color: 'var(--color-text)',
                marginBottom: '0.375rem',
              }}
            >
              Details / Specific Instructions
            </label>
            <textarea
              rows={4}
              value={formMessage}
              onChange={(e) => setFormMessage(e.target.value)}
              placeholder="Provide context or instructions for the operations team..."
              required
              style={{
                width: '100%',
                padding: '0.625rem 0.875rem',
                backgroundColor: 'var(--color-input-bg)',
                color: 'var(--color-text)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.875rem',
                outline: 'none',
                boxSizing: 'border-box',
                fontFamily: 'inherit',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
            <Button type="button" variant="ghost" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              icon={<Send size={15} />}
            >
              Submit to Manager
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
