import React from 'react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import {
  FileText,
  Image as ImageIcon,
  History,
  Eye,
  EyeOff,
  Edit3,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react';
import type { OccurrenceEntry } from '../types';
import {
  extractBranchTimeZone,
  formatDateTimeInZone,
  formatUtcTooltip,
} from '../../../utils/timezone';

interface EntryDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  entry: OccurrenceEntry | null;
  onOpenCorrection: (entry: OccurrenceEntry) => void;
  onToggleVisibility: (entryId: string, isHidden: boolean) => Promise<void>;
  isManager?: boolean;
}

export const EntryDetailModal: React.FC<EntryDetailModalProps> = ({
  isOpen,
  onClose,
  entry,
  onOpenCorrection,
  onToggleVisibility,
  isManager = false,
}) => {
  const [isTogglingVisibility, setIsTogglingVisibility] = React.useState(false);

  if (!entry) return null;

  const handleToggle = async () => {
    try {
      setIsTogglingVisibility(true);
      await onToggleVisibility(entry.id, !entry.is_hidden_from_report);
    } finally {
      setIsTogglingVisibility(false);
    }
  };

  const branchTz = extractBranchTimeZone(entry);
  const formattedEventTime = formatDateTimeInZone(entry.time_of_event, branchTz);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Occurrence Entry — ${entry.entry_number}`} maxWidth="750px">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Top Badges & Controls */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            paddingBottom: '12px',
            borderBottom: '1px solid var(--color-border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span
              style={{
                display: 'inline-block',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--color-primary-muted)',
                color: 'var(--color-text)',
                fontWeight: 600,
                fontSize: '12px',
                textTransform: 'uppercase',
                border: '1px solid var(--color-primary-border)',
              }}
            >
              {entry.type.replace(/_/g, ' ')}
            </span>

            <span
              style={{
                display: 'inline-block',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: entry.version > 1 ? 'var(--color-warning-bg)' : 'var(--color-surface)',
                color: entry.version > 1 ? 'var(--color-warning)' : 'var(--color-text-muted)',
                fontWeight: 600,
                fontSize: '12px',
                border: '1px solid var(--color-border)',
              }}
            >
              Version {entry.version}
            </span>

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: entry.is_hidden_from_report
                  ? 'var(--color-danger-bg)'
                  : 'var(--color-success-bg)',
                color: entry.is_hidden_from_report ? 'var(--color-danger)' : 'var(--color-success)',
                fontWeight: 600,
                fontSize: '12px',
                border: '1px solid var(--color-border)',
              }}
            >
              {entry.is_hidden_from_report ? <EyeOff size={14} /> : <Eye size={14} />}
              {entry.is_hidden_from_report ? 'Hidden from Daily PDF' : 'Included in Daily PDF'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            {isManager && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleToggle}
                isLoading={isTogglingVisibility}
                title={entry.is_hidden_from_report ? 'Include in Daily PDF report' : 'Hide from Daily PDF report'}
              >
                {entry.is_hidden_from_report ? (
                  <>
                    <Eye size={14} style={{ marginRight: '5px' }} />
                    Show in Report
                  </>
                ) : (
                  <>
                    <EyeOff size={14} style={{ marginRight: '5px' }} />
                    Hide in Report
                  </>
                )}
              </Button>
            )}

            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                onClose();
                onOpenCorrection(entry);
              }}
            >
              <Edit3 size={14} style={{ marginRight: '5px' }} />
              Make Correction
            </Button>
          </div>
        </div>

        {/* Overview Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '12px',
            backgroundColor: 'var(--color-surface)',
            padding: '14px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            fontSize: '13px',
          }}
        >
          <div>
            <div style={{ color: 'var(--color-text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
              Branch / Site
            </div>
            <div style={{ fontWeight: 600, marginTop: '2px' }}>{entry.branch_name || 'N/A'}</div>
          </div>

          <div>
            <div style={{ color: 'var(--color-text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
              Time of Event (Branch Time)
            </div>
            <div style={{ fontWeight: 600, marginTop: '2px' }} title={formatUtcTooltip(entry.time_of_event)}>
              {formattedEventTime}
            </div>
          </div>

          <div>
            <div style={{ color: 'var(--color-text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
              Author (Officer)
            </div>
            <div style={{ fontWeight: 600, marginTop: '2px' }}>{entry.author_name || 'Guard'}</div>
          </div>

          <div>
            <div style={{ color: 'var(--color-text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>
              Assigned Shift
            </div>
            <div style={{ fontWeight: 600, marginTop: '2px' }}>{entry.shift_name || 'Standard Site Shift'}</div>
          </div>
        </div>

        {/* Narrative Box */}
        <div>
          <label style={{ display: 'block', marginBottom: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
            Current Narrative Description
          </label>
          <div
            style={{
              padding: '14px',
              backgroundColor: 'var(--color-input-bg)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              color: 'var(--color-text)',
              fontSize: '14px',
              lineHeight: 1.6,
              whiteSpace: 'pre-wrap',
            }}
          >
            {entry.narrative}
          </div>
        </div>

        {/* Attachments Section */}
        {entry.attachments && entry.attachments.length > 0 && (
          <div>
            <label style={{ display: 'block', marginBottom: '8px', fontSize: '12px', fontWeight: 600, color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>
              Attached Files ({entry.attachments.length})
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '10px' }}>
              {entry.attachments.map((att) => {
                const isPdf = att.file_type.includes('pdf') || att.original_name.toLowerCase().endsWith('.pdf');
                return (
                  <a
                    key={att.id}
                    href={att.file_url}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      backgroundColor: 'var(--color-surface)',
                      border: '1px solid var(--color-border)',
                      borderRadius: 'var(--radius-md)',
                      color: 'var(--color-text)',
                      textDecoration: 'none',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                      {isPdf ? (
                        <FileText size={18} style={{ color: 'var(--color-danger)' }} />
                      ) : (
                        <ImageIcon size={18} style={{ color: 'var(--color-info)' }} />
                      )}
                      <div style={{ overflow: 'hidden' }}>
                        <div
                          style={{
                            fontSize: '13px',
                            fontWeight: 500,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {att.original_name}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                          {(att.file_size / 1024).toFixed(0)} KB (v{att.version_number})
                        </div>
                      </div>
                    </div>
                    <ExternalLink size={14} style={{ color: 'var(--color-text-muted)', flexShrink: 0 }} />
                  </a>
                );
              })}
            </div>
          </div>
        )}

        {/* Immutable Version History Timeline */}
        {entry.versions && entry.versions.length > 0 && (
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                marginBottom: '10px',
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--color-text-muted)',
                textTransform: 'uppercase',
              }}
            >
              <History size={15} />
              <span>Immutable Version Audit History ({entry.versions.length})</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {entry.versions.map((ver) => (
                <div
                  key={ver.id}
                  style={{
                    padding: '12px 14px',
                    backgroundColor: 'var(--color-surface)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                    borderLeft: `4px solid ${ver.version_number === entry.version ? 'var(--color-primary)' : 'var(--color-border)'}`,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '6px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          color: ver.version_number === entry.version ? 'var(--color-primary)' : 'var(--color-text)',
                        }}
                      >
                        Version {ver.version_number}
                      </span>
                      <span style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>
                        by {ver.author_name}
                      </span>
                    </div>
                    <span
                      style={{ fontSize: '11px', color: 'var(--color-text-dim)' }}
                      title={formatUtcTooltip(ver.created_at)}
                    >
                      {formatDateTimeInZone(ver.created_at, branchTz, { includeSeconds: true })}
                    </span>
                  </div>

                  {ver.correction_reason && (
                    <div
                      style={{
                        fontSize: '12px',
                        color: 'var(--color-warning)',
                        marginBottom: '6px',
                        fontStyle: 'italic',
                      }}
                    >
                      Reason: "{ver.correction_reason}"
                    </div>
                  )}

                  <div style={{ fontSize: '13px', color: 'var(--color-text)', whiteSpace: 'pre-wrap' }}>
                    {ver.narrative}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
};
