import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Building2,
  CalendarCheck,
  QrCode,
  ShieldAlert,
  FileText,
  MessageSquareText,
  Shield,
  X,
} from 'lucide-react';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const navItems = [
  { path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { path: '/branches', label: 'Branches & Map', icon: Building2 },
  { path: '/attendance', label: 'Attendance', icon: CalendarCheck },
  { path: '/patrols', label: 'Patrol Scans', icon: QrCode },
  { path: '/incidents', label: 'Incidents', icon: ShieldAlert },
  { path: '/reports', label: 'Reports', icon: FileText },
  { path: '/requests', label: 'Requests & Support', icon: MessageSquareText },
];

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
}) => {
  return (
    <aside className={`client-sidebar ${isOpen ? 'open' : ''}`}>
      {/* Brand Header */}
      <div
        style={{
          height: '64px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 1.25rem',
          borderBottom: '1px solid var(--color-border)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
          
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              boxShadow: '0 2px 4px rgba(235, 5, 5, 0.4)',
              flexShrink: 0,
            }}
          >
            <Shield size={20} />
          </div>
          
          <div>
            <div
              style={{
                fontWeight: 800,
                fontSize: '0.9375rem',
                letterSpacing: '0.02em',
                color: 'var(--color-text)',
                lineHeight: 1.1,
              }}
            >
              RSG
            </div>
            <div
              style={{
                fontSize: '0.6875rem',
                color: 'var(--color-text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                fontWeight: 600,
              }}
            >
              Client Portal
            </div>
          </div>
        </div>

        {/* Close (X) button: hidden on >=1024px by .client-sidebar-close-btn */}
        <button
          type="button"
          onClick={onClose}
          className="client-sidebar-close-btn"
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--color-text-muted)',
            cursor: 'pointer',
            padding: '0.375rem',
            borderRadius: 'var(--radius-sm)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          aria-label="Close navigation"
        >
          <X size={20} />
        </button>
      </div>

      {/* Navigation Links (click auto-closes drawer on mobile) */}
      <nav
        style={{
          flex: 1,
          padding: '1rem 0.75rem',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.25rem',
        }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              onClick={onClose}
              style={({ isActive }) => ({
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.625rem 0.875rem',
                borderRadius: 'var(--radius-md)',
                color: isActive ? '#ffffff' : 'var(--color-text-muted)',
                backgroundColor: isActive ? 'var(--color-primary)' : 'transparent',
                fontWeight: isActive ? 600 : 500,
                fontSize: '0.875rem',
                textDecoration: 'none',
                transition: 'background-color 0.15s ease, color 0.15s ease',
              })}
            >
              <Icon size={18} style={{ flexShrink: 0 }} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Footer info badge */}
      <div
        style={{
          padding: '0.875rem 1rem',
          borderTop: '1px solid var(--color-border)',
          fontSize: '0.75rem',
          color: 'var(--color-text-muted)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.25rem',
          flexShrink: 0,
        }}
      >
        <div style={{ fontWeight: 600, color: 'var(--color-text)' }}>
          Region Security Guarding
        </div>
        <div>Authorized Client Access</div>
      </div>
    </aside>
  );
};
