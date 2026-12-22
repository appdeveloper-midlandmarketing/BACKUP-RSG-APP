import React from 'react';
import { Link } from 'react-router-dom';
import { Sun, Moon, LogOut, Building, Menu } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../common/Button';
import { NotificationBell } from '../../features/notifications/NotificationBell';
import '../../features/notifications/notifications.css';

interface TopBarProps {
  onToggleSidebar?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onToggleSidebar }) => {
  const { user, client, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const currentUser = user || client;
  const isDark = theme === 'dark';
  const themeLabel = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <header
      style={{
        height: '64px',
        backgroundColor: 'var(--color-surface)',
        borderBottom: '1px solid var(--color-border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        padding: '0 1.5rem',
        position: 'sticky',
        top: 0,
        zIndex: 30,
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* Left: Hamburger (Visible only on <1024px via .client-hamburger-btn) & Client Identity */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          flex: 1,
          minWidth: 0,
        }}
      >
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="client-hamburger-btn"
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--color-text)',
              cursor: 'pointer',
              padding: '0.375rem',
              borderRadius: 'var(--radius-sm)',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
            aria-label="Open navigation menu"
          >
            <Menu size={22} />
          </button>
        )}

        <Link
          to="/profile"
          aria-label="Open company profile"
          title="View Company Profile & Billing"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            minWidth: 0,
            maxWidth: '100%',
            textDecoration: 'none',
            color: 'inherit',
            padding: '4px 10px 4px 4px',
            marginLeft: '-4px',
            borderRadius: 'var(--radius-full)',
            transition: 'background-color 0.15s ease',
          }}
        >
          {currentUser?.contact_photo ? (
            <img
              src={currentUser.contact_photo}
              alt={currentUser.name}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: 'var(--radius-full)',
                objectFit: 'cover',
                border: '2px solid var(--color-primary)',
                flexShrink: 0,
              }}
            />
          ) : (
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--color-primary-muted)',
                color: 'var(--color-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '0.875rem',
                border: '1px solid var(--color-primary-border)',
                flexShrink: 0,
              }}
            >
              {currentUser?.name ? (
                currentUser.name.substring(0, 2).toUpperCase()
              ) : (
                <Building size={18} />
              )}
            </div>
          )}

          <div style={{ minWidth: 0, overflow: 'hidden' }}>
            <div
              style={{
                fontWeight: 700,
                fontSize: '0.9375rem',
                color: 'var(--color-text)',
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {currentUser?.name || 'Client Portal'}
            </div>
            <div
              style={{
                fontSize: '0.75rem',
                color: 'var(--color-text-muted)',
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Welcome, {currentUser?.contact_name || 'Authorised Client'}
            </div>
          </div>
        </Link>
      </div>

      {/* Right: Notification Bell, Theme Switch, Sign Out — equal 12px gaps & 40px height */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          flexShrink: 0,
        }}
      >
        <NotificationBell />

        <button
          type="button"
          onClick={toggleTheme}
          className="cp-topbar-glass-btn"
          aria-label={themeLabel}
          title={themeLabel}
        >
          <span className="cp-theme-icon-stage" aria-hidden="true">
            <span className={`cp-theme-icon cp-theme-icon-sun${isDark ? ' is-active' : ''}`}>
              <Sun size={18} />
            </span>
            <span className={`cp-theme-icon cp-theme-icon-moon${!isDark ? ' is-active' : ''}`}>
              <Moon size={18} />
            </span>
          </span>
        </button>

        <Button
          variant="outline"
          size="sm"
          onClick={logout}
          icon={<LogOut size={15} />}
          style={{
            height: '40px',
            border: '1px solid var(--color-border)',
            flexShrink: 0,
            whiteSpace: 'nowrap',
          }}
        >
          <span className="hide-on-mobile">Sign Out</span>
        </Button>
      </div>
    </header>
  );
};
