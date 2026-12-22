import React, { useState, useEffect } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { pluginOverlays } from '../../plugins/plugin.list';

export const AppLayout: React.FC = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  // Auto-close drawer on route navigation on smaller screens
  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  return (
    <div
      style={{
        display: 'flex',
        minHeight: '100vh',
        backgroundColor: 'var(--color-bg)',
        width: '100%',
        position: 'relative',
      }}
    >
      <style>{`
        /* ================================================================
           Shared Layout Rules:
           - On >= 1024px: sidebar is a fixed 240px column.
             The main area starts after 240px (margin-left: 240px).
             Top bar and all content are beside it.
             No X button, no backdrop overlay, no hamburger button.
           - Below 1024px: sidebar is a slide-over drawer (transform: translateX(-100%)).
             Opens from hamburger button with X button and backdrop.
             Main area has margin-left: 0 and 100% width.
           ================================================================ */
        .client-sidebar {
          width: 240px;
          height: 100vh;
          position: fixed;
          top: 0;
          bottom: 0;
          left: 0;
          z-index: 100;
          background-color: var(--color-bg-sidebar);
          border-right: 1px solid var(--color-border);
          display: flex;
          flex-direction: column;
          box-sizing: border-box;
          transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .client-main-area {
          flex: 1;
          margin-left: 240px;
          display: flex;
          flex-direction: column;
          min-width: 0;
          width: calc(100% - 240px);
          box-sizing: border-box;
        }

        .client-mobile-backdrop {
          display: none;
        }

        .client-sidebar-close-btn {
          display: none !important;
        }

        .client-hamburger-btn {
          display: none !important;
        }

        @media (max-width: 1023.98px) {
          .client-sidebar {
            width: 260px;
            transform: translateX(-100%);
            box-shadow: none;
          }
          .client-sidebar.open {
            transform: translateX(0);
            box-shadow: 0 0 35px rgba(0, 0, 0, 0.65);
          }
          .client-main-area {
            margin-left: 0 !important;
            width: 100% !important;
          }
          .client-mobile-backdrop {
            display: block;
            position: fixed;
            inset: 0;
            background-color: rgba(0, 0, 0, 0.65);
            backdrop-filter: blur(3px);
            z-index: 90;
          }
          .client-sidebar-close-btn {
            display: inline-flex !important;
          }
          .client-hamburger-btn {
            display: inline-flex !important;
          }
          .hide-on-mobile {
            display: none !important;
          }
          .branches-grid {
            grid-template-columns: 1fr !important;
          }
        }

        @media (max-width: 640px) {
          .app-main-container {
            padding: 1rem 0.75rem !important;
          }
          .metric-cards-grid {
            grid-template-columns: 1fr 1fr !important;
            gap: 0.75rem !important;
          }
          .dual-column-grid {
            grid-template-columns: 1fr !important;
          }
        }

        @media (max-width: 420px) {
          .metric-cards-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>

      {/* Mobile Drawer Backdrop (< 1024px) */}
      {sidebarOpen && (
        <div
          className="client-mobile-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      {/* Main Area: TopBar + Page content */}
      <div className="client-main-area">
        <TopBar onToggleSidebar={() => setSidebarOpen(!sidebarOpen)} />
        <main
          className="app-main-container"
          style={{
            flex: 1,
            padding: '1.5rem',
            maxWidth: '1440px',
            width: '100%',
            margin: '0 auto',
            boxSizing: 'border-box',
          }}
        >
          <ErrorBoundary
            scope="page"
            resetKey={location.pathname}
            onNavigateDashboard={() => navigate('/dashboard')}
          >
            <Outlet />
            {pluginOverlays.map(({ name, Component }) => <Component key={name} />)}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
};
