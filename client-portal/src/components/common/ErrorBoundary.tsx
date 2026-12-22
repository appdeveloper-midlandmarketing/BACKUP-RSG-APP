import React from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  scope?: 'root' | 'page';
  resetKey?: string;
  onNavigateDashboard?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
}

const isDev = Boolean(import.meta.env?.DEV);

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    componentStack: null,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    this.setState({
      error,
      componentStack: info?.componentStack || null,
    });
    if (isDev) {
      // eslint-disable-next-line no-console
      console.error(`[ErrorBoundary:${this.props.scope || 'page'}]`, error, info?.componentStack);
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null, componentStack: null });
    }
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleBackToDashboard = (): void => {
    this.setState({ hasError: false, error: null, componentStack: null });
    if (this.props.onNavigateDashboard) {
      this.props.onNavigateDashboard();
    } else {
      window.location.assign('/dashboard');
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isRoot = this.props.scope === 'root';
    const title = isRoot ? 'Unable to display the Client Portal' : 'This page ran into a problem';
    const subtitle = isRoot
      ? 'An unexpected error prevented the portal from rendering. You can reload the page or return to the Dashboard.'
      : 'Something went wrong while rendering this page. The navigation bar is still available, or you can reload or return to the Dashboard.';

    return (
      <div
        role="alert"
        style={{
          minHeight: isRoot ? '100vh' : 'calc(100vh - 140px)',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px 16px',
          background: isRoot ? 'var(--dash-page-bg, var(--color-bg, #333333))' : 'transparent',
          color: 'var(--dash-text, var(--color-text, #ffffff))',
          fontFamily: 'var(--font-family, sans-serif)',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '540px',
            background: 'var(--dash-card-bg, var(--color-surface, #3d3d3d))',
            border: 'var(--dash-card-border, 1px solid #4a4a4a)',
            boxShadow: 'var(--dash-card-shadow, 0 12px 32px rgba(0, 0, 0, 0.28))',
            backdropFilter: 'var(--dash-card-blur, blur(14px))',
            WebkitBackdropFilter: 'var(--dash-card-blur, blur(14px))',
            borderRadius: 'var(--dash-card-radius, 20px)',
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                background: 'var(--dash-red-accent-bg, rgba(235, 5, 5, 0.14))',
                color: 'var(--color-primary, #eb0505)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={20} aria-hidden="true" />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 800, lineHeight: 1.3 }}>
                {title}
              </h1>
              <p
                style={{
                  margin: '6px 0 0',
                  fontSize: '13.5px',
                  color: 'var(--dash-text-muted, var(--color-text-muted, #bdbdbd))',
                  lineHeight: 1.5,
                }}
              >
                {subtitle}
              </p>
            </div>
          </div>

          {isDev && this.state.error && (
            <pre
              style={{
                margin: 0,
                padding: '12px',
                borderRadius: '12px',
                background: 'var(--dash-inner-bg, rgba(0, 0, 0, 0.22))',
                border: '1px solid var(--dash-inner-border, var(--color-border, #4a4a4a))',
                color: 'var(--dash-text, var(--color-text, #ffffff))',
                fontSize: '11.5px',
                lineHeight: 1.45,
                overflowX: 'auto',
                maxHeight: '180px',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {this.state.error.message}
              {this.state.componentStack ? `\n${this.state.componentStack.trim()}` : ''}
            </pre>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                height: '38px',
                padding: '0 16px',
                borderRadius: '10px',
                backgroundColor: 'var(--color-primary, #eb0505)',
                border: '1px solid var(--color-primary, #eb0505)',
                color: '#ffffff',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} aria-hidden="true" />
              <span>Reload page</span>
            </button>

            <button
              type="button"
              onClick={this.handleBackToDashboard}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '7px',
                height: '38px',
                padding: '0 16px',
                borderRadius: '10px',
                background: 'var(--dash-control-bg, rgba(255, 255, 255, 0.08))',
                border: '1px solid var(--dash-inner-border, var(--color-border, #4a4a4a))',
                color: 'var(--dash-text, var(--color-text, #ffffff))',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Home size={14} aria-hidden="true" />
              <span>Back to Dashboard</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export interface SectionErrorBoundaryProps {
  children: React.ReactNode;
  sectionName: string;
  resetKey?: string;
  onRetry?: () => void;
}

interface SectionErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class SectionErrorBoundary extends React.Component<
  SectionErrorBoundaryProps,
  SectionErrorBoundaryState
> {
  state: SectionErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error): Partial<SectionErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    if (isDev) {
      // eslint-disable-next-line no-console
      console.error(`[SectionErrorBoundary:${this.props.sectionName}]`, error, info?.componentStack);
    }
  }

  componentDidUpdate(prevProps: SectionErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onRetry?.();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <section
        className="cp-card"
        role="alert"
        aria-label={`${this.props.sectionName} error`}
        style={{
          borderColor: 'var(--color-danger)',
          gap: '10px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <AlertTriangle size={16} style={{ color: 'var(--color-danger)', flexShrink: 0 }} aria-hidden="true" />
            <div>
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: 'var(--dash-text)' }}>
                Unable to display {this.props.sectionName}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--dash-text-muted)' }}>
                This section encountered an error while rendering. Other report sections remain available.
              </div>
            </div>
          </div>

          <button type="button" className="cp-retry-btn" onClick={this.handleRetry}>
            <RefreshCw size={12} style={{ marginRight: '5px', verticalAlign: '-2px' }} aria-hidden="true" />
            Retry
          </button>
        </div>

        {isDev && this.state.error && (
          <div
            style={{
              fontSize: '11px',
              color: 'var(--dash-text-muted)',
              padding: '8px 10px',
              borderRadius: '8px',
              background: 'var(--dash-inner-bg)',
              border: '1px solid var(--dash-inner-border)',
              wordBreak: 'break-word',
            }}
          >
            {this.state.error.message}
          </div>
        )}
      </section>
    );
  }
}
