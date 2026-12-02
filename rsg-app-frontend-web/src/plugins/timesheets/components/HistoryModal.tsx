import React from 'react';
import { History, User } from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import type { Timesheet, TimesheetHistoryEntry } from '../types';

interface HistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  timesheet: Timesheet | null;
  history: TimesheetHistoryEntry[];
  loading: boolean;
}

export const HistoryModal: React.FC<HistoryModalProps> = ({
  isOpen,
  onClose,
  timesheet,
  history,
  loading,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="720px"
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <History size={18} style={{ color: 'var(--color-primary)' }} />
          <span>
            Timesheet Audit History
            {timesheet ? ` — ${timesheet.user_name || ''} (${timesheet.week_start})` : ''}
          </span>
        </div>
      }
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {loading ? (
        <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
          Loading change history...
        </div>
      ) : history.length === 0 ? (
        <div style={{ padding: '32px', textAlign: 'center', color: 'var(--color-text-muted)' }}>
          No history entries recorded yet.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {history.map((entry) => (
            <div
              key={entry.id}
              style={{
                padding: '14px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--color-border)',
                backgroundColor: 'var(--color-bg-darker)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginBottom: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="badge badge-info">{entry.action}</span>
                  {entry.previous_status ? (
                    <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                      {entry.previous_status} → <strong>{entry.new_status}</strong>
                    </span>
                  ) : (
                    <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                      Status: <strong>{entry.new_status}</strong>
                    </span>
                  )}
                </div>
                <span style={{ fontSize: '12px', color: 'var(--color-text-dim)' }}>
                  {new Date(entry.created_at).toISOString().replace('T', ' ').slice(0, 19)} UTC
                </span>
              </div>

              <div style={{ fontSize: '13px', color: 'var(--color-text)', marginBottom: '6px' }}>
                {entry.summary}
              </div>

              {entry.reason && (
                <div
                  style={{
                    fontSize: '12px',
                    color: 'var(--color-text-muted)',
                    padding: '6px 10px',
                    backgroundColor: 'var(--color-surface)',
                    borderRadius: 'var(--radius-sm)',
                    borderLeft: '3px solid var(--color-primary)',
                    marginBottom: '6px',
                  }}
                >
                  <strong>Reason / Note:</strong> {entry.reason}
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '12px',
                  color: 'var(--color-text-dim)',
                }}
              >
                <User size={12} />
                <span>
                  {entry.actor_name} ({entry.actor_role})
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};
