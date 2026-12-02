import React, { useState } from 'react';
import { Image, Video, Download, X, Maximize2 } from 'lucide-react';
import type { IncidentAttachment } from '../types';

interface IncidentMediaGalleryProps {
  attachments: IncidentAttachment[];
}

export const IncidentMediaGallery: React.FC<IncidentMediaGalleryProps> = ({ attachments }) => {
  const [selectedAttachment, setSelectedAttachment] = useState<IncidentAttachment | null>(null);

  if (!attachments || attachments.length === 0) {
    return (
      <div
        style={{
          padding: '24px',
          textAlign: 'center',
          backgroundColor: 'var(--color-bg-darker)',
          borderRadius: '8px',
          border: '1px dashed var(--color-border)',
          color: 'var(--color-text-muted)',
          fontSize: '0.9rem',
        }}
      >
        No photo or video evidence attached to this incident.
      </div>
    );
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const isVideo = (type: string, name: string): boolean => {
    return type.startsWith('video/') || name.toLowerCase().endsWith('.mp4');
  };

  return (
    <>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
          gap: '16px',
        }}
      >
        {attachments.map((file) => {
          const video = isVideo(file.file_type, file.file_name);
          return (
            <div
              key={file.id}
              style={{
                backgroundColor: 'var(--color-bg-darker)',
                border: '1px solid var(--color-border)',
                borderRadius: '8px',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                transition: 'border-color 0.15s ease',
              }}
            >
              {/* Media Preview Box */}
              <div
                onClick={() => setSelectedAttachment(file)}
                style={{
                  position: 'relative',
                  height: '140px',
                  backgroundColor: '#1a1a1a',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                {video ? (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '8px',
                      color: 'var(--color-text)',
                    }}
                  >
                    <div
                      style={{
                        width: '44px',
                        height: '44px',
                        borderRadius: '50%',
                        backgroundColor: 'rgba(235, 5, 5, 0.85)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Video size={24} />
                    </div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                      MP4 Video
                    </span>
                  </div>
                ) : (
                  <img
                    src={file.file_url}
                    alt={file.original_name}
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                    }}
                    onError={(e) => {
                      // Fallback icon on image load failure
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                )}

                <div
                  style={{
                    position: 'absolute',
                    top: '8px',
                    right: '8px',
                    backgroundColor: 'rgba(0,0,0,0.65)',
                    borderRadius: '4px',
                    padding: '4px 6px',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.7rem',
                  }}
                >
                  <Maximize2 size={12} />
                  <span>Preview</span>
                </div>
              </div>

              {/* Media Info Footer */}
              <div
                style={{
                  padding: '10px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderTop: '1px solid var(--color-border)',
                }}
              >
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginRight: '8px' }}>
                  <div
                    style={{
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      color: 'var(--color-text)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={file.original_name}
                  >
                    {file.original_name}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--color-text-muted)', marginTop: '2px' }}>
                    {formatFileSize(file.file_size)}
                  </div>
                </div>

                <a
                  href={file.file_url}
                  download={file.original_name}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    color: 'var(--color-text-muted)',
                    padding: '6px',
                    borderRadius: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textDecoration: 'none',
                  }}
                  title="Download File"
                >
                  <Download size={16} />
                </a>
              </div>
            </div>
          );
        })}
      </div>

      {/* Lightbox / Media Modal */}
      {selectedAttachment && (
        <div
          onClick={() => setSelectedAttachment(null)}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.85)',
            zIndex: 10000,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'relative',
              maxWidth: '90vw',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              backgroundColor: 'var(--color-surface)',
              borderRadius: '8px',
              border: '1px solid var(--color-border)',
              padding: '16px',
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '12px',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-text)' }}>
                {isVideo(selectedAttachment.file_type, selectedAttachment.file_name) ? (
                  <Video size={18} color="var(--color-primary)" />
                ) : (
                  <Image size={18} color="var(--color-primary)" />
                )}
                <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{selectedAttachment.original_name}</span>
                <span style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                  ({formatFileSize(selectedAttachment.file_size)})
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <a
                  href={selectedAttachment.file_url}
                  download={selectedAttachment.original_name}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    color: '#ffffff',
                    backgroundColor: 'var(--color-surface-hover)',
                    padding: '6px 12px',
                    borderRadius: '4px',
                    fontSize: '0.8rem',
                    textDecoration: 'none',
                  }}
                >
                  <Download size={14} /> Download
                </a>
                <button
                  type="button"
                  onClick={() => setSelectedAttachment(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--color-text-muted)',
                    cursor: 'pointer',
                    padding: '4px',
                  }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Media Content */}
            <div style={{ maxWidth: '100%', maxHeight: '72vh', overflow: 'hidden', display: 'flex', justifyContent: 'center' }}>
              {isVideo(selectedAttachment.file_type, selectedAttachment.file_name) ? (
                <video
                  src={selectedAttachment.file_url}
                  controls
                  autoPlay
                  style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: '4px' }}
                />
              ) : (
                <img
                  src={selectedAttachment.file_url}
                  alt={selectedAttachment.original_name}
                  style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain', borderRadius: '4px' }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
