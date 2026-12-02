import React from 'react';
import { AlertTriangle, Info, AlertCircle, X } from 'lucide-react';

interface ErrorBannerProps {
  message: string;
  type?: 'error' | 'warning' | 'info';
  onDismiss?: () => void;
  className?: string;
}

export const ErrorBanner: React.FC<ErrorBannerProps> = ({
  message,
  type = 'error',
  onDismiss,
  className = '',
}) => {
  if (!message) return null;

  const getColors = () => {
    switch (type) {
      case 'warning':
        return {
          bg: 'var(--color-warning-bg)',
          border: 'var(--color-warning)',
          text: 'var(--color-text)',
          icon: <AlertTriangle size={18} color="var(--color-warning)" />,
        };
      case 'info':
        return {
          bg: 'var(--color-info-bg)',
          border: 'var(--color-info)',
          text: 'var(--color-text)',
          icon: <Info size={18} color="var(--color-info)" />,
        };
      case 'error':
      default:
        return {
          bg: 'var(--color-danger-bg)',
          border: 'var(--color-danger)',
          text: 'var(--color-text)',
          icon: <AlertCircle size={18} color="var(--color-danger)" />,
        };
    }
  };

  const styleConfig = getColors();

  return (
    <div
      className={`alert-banner ${className}`}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '0.75rem',
        padding: '0.75rem 1rem',
        backgroundColor: styleConfig.bg,
        border: `1px solid ${styleConfig.border}`,
        borderRadius: 'var(--radius-md)',
        marginBottom: '1rem',
        fontSize: '0.875rem',
        color: styleConfig.text,
      }}
    >
      <div style={{ flexShrink: 0, marginTop: '2px' }}>{styleConfig.icon}</div>
      <div style={{ flex: 1, lineHeight: 1.4 }}>{message}</div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--color-text-muted)',
            cursor: 'pointer',
            padding: 0,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
};
