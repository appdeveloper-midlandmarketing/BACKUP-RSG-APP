import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Briefcase,
  Building2,
  Users,
  CalendarDays,
  Clock,
  QrCode,
  AlertTriangle,
  Map,
  History,
  LogOut,
  Menu,
  X,
  User as UserIcon,
  KeyRound,
  ChevronDown,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { Input } from '../common/Input';
import { api } from '../../api/client';
import { ThemeToggle } from '../../features/theme-switcher';
import { getPluginNavItems } from '../../plugins';
import rsgLogo from '/RSG logo.png';

const DROPDOWNS_STORAGE_KEY = 'rsg_sidebar_open_menus';

interface SubNavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
}

interface MainNavItem {
  key: string;
  to: string;
  label: string;
  icon: React.ReactNode;
  children?: SubNavItem[];
}

export const AppLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const menuItems: MainNavItem[] = [
    {
      key: 'dashboard',
      to: '/dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard size={20} />,
    },
    {
      key: 'clients',
      to: '/clients',
      label: 'Clients',
      icon: <Briefcase size={20} />,
      children: [
        { to: '/branches', label: 'Branches', icon: <Building2 size={16} /> },
      ],
    },
    {
      key: 'employees',
      to: '/employees',
      label: 'Employees',
      icon: <Users size={20} />,
      children: [
        { to: '/attendance', label: 'Attendance', icon: <Clock size={16} /> },
      ],
    },
    {
      key: 'shifts',
      to: '/shifts',
      label: 'Shifts & Rota',
      icon: <CalendarDays size={20} />,
      children: [
        { to: '/shifts/history', label: 'Shift History', icon: <History size={16} /> },
      ],
    },
    {
      key: 'patrol',
      to: '/patrol',
      label: 'Patrol QRs & Logs',
      icon: <QrCode size={20} />,
    },
    {
      key: 'alerts',
      to: '/alerts',
      label: 'Alerts Queue',
      icon: <AlertTriangle size={20} />,
    },
    {
      key: 'live-map',
      to: '/live-map',
      label: 'Live Map',
      icon: <Map size={20} />,
    },
    ...getPluginNavItems().map((item) => ({
      key: item.key,
      to: item.to,
      label: item.label,
      icon: item.icon || <Sparkles size={20} />,
      children: item.children?.map((sub) => ({
        to: sub.to,
        label: sub.label,
        icon: sub.icon || <ChevronRight size={16} />,
      })),
    })),
  ];

  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>(() => {
    let savedObj: Record<string, boolean> = {};
    try {
      const saved = localStorage.getItem(DROPDOWNS_STORAGE_KEY);
      if (saved) {
        savedObj = JSON.parse(saved);
      }
    } catch {
      // Ignore storage errors
    }

    const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
    if (pathname.startsWith('/branches')) savedObj['clients'] = true;
    if (pathname.startsWith('/attendance')) savedObj['employees'] = true;
    if (pathname.startsWith('/shifts/history')) savedObj['shifts'] = true;

    for (const pluginItem of getPluginNavItems()) {
      if (pluginItem.children?.some((c) => pathname.startsWith(c.to))) {
        savedObj[pluginItem.key] = true;
      }
    }

    return savedObj;
  });

  // When a sub page is opened, automatically open its main menu and keep it open
  useEffect(() => {
    const pathname = location.pathname;
    let autoOpenKey: string | null = null;
    if (pathname.startsWith('/branches')) autoOpenKey = 'clients';
    else if (pathname.startsWith('/attendance')) autoOpenKey = 'employees';
    else if (pathname.startsWith('/shifts/history')) autoOpenKey = 'shifts';
    else {
      const matched = getPluginNavItems().find((p) =>
        p.children?.some((c) => pathname.startsWith(c.to))
      );
      if (matched) autoOpenKey = matched.key;
    }

    if (autoOpenKey) {
      setOpenMenus((prev) => {
        if (prev[autoOpenKey!]) return prev;
        const next = { ...prev, [autoOpenKey!]: true };
        try {
          localStorage.setItem(DROPDOWNS_STORAGE_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    }
  }, [location.pathname]);

  const toggleMenu = (key: string) => {
    setOpenMenus((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(DROPDOWNS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const isMainActive = (item: MainNavItem) => {
    const path = location.pathname;
    if (item.key === 'dashboard') {
      return path === '/dashboard' || path === '/';
    }
    if (item.key === 'clients') {
      return (path === '/clients' || path.startsWith('/clients/')) && !path.startsWith('/branches');
    }
    if (item.key === 'employees') {
      return (path === '/employees' || path.startsWith('/employees/')) && !path.startsWith('/attendance');
    }
    if (item.key === 'shifts') {
      return (path === '/shifts' || path.startsWith('/shifts/')) && !path.startsWith('/shifts/history');
    }
    if (item.key === 'patrol') {
      return path === '/patrol' || path.startsWith('/patrol/');
    }
    if (item.key === 'alerts') {
      return path === '/alerts' || path.startsWith('/alerts/');
    }
    if (item.key === 'live-map') {
      return path === '/live-map' || path.startsWith('/live-map/');
    }
    return path === item.to;
  };

  const isSubActive = (to: string) => {
    const path = location.pathname;
    if (to === '/shifts/history') {
      return path.startsWith('/shifts/history');
    }
    return path === to || path.startsWith(`${to}/`);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const handleChangePassword = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters long');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match');
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setPasswordSuccess(res.message || 'Password changed successfully');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => {
        setPasswordModalOpen(false);
        setPasswordSuccess(null);
      }, 1500);
    } catch (err: any) {
      setPasswordError(err.message || 'Failed to change password. Please check your current password.');
    } finally {
      setIsChangingPassword(false);
    }
  };

  return (
    <div style={{ display: 'flex', minHeight: '100vh', backgroundColor: 'var(--color-bg)' }}>
      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.7)',
            zIndex: 90,
            backdropFilter: 'blur(3px)',
          }}
        />
      )}

      {/* Sidebar */}
      <aside
        style={{
          width: '260px',
          backgroundColor: 'var(--color-bg-sidebar)',
          borderRight: '1px solid var(--color-border)',
          display: 'flex',
          flexDirection: 'column',
          zIndex: 100,
          position: 'fixed',
          top: 0,
          bottom: 0,
          left: 0,
          transform: mobileMenuOpen ? 'translateX(0)' : undefined,
          transition: 'transform var(--transition-normal)',
        }}
        className={`rsg-sidebar ${mobileMenuOpen ? 'open' : ''}`}
      >
        {/* Brand / Logo Header */}
        <div
          style={{
            padding: '24px 20px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <img
              src={rsgLogo}
              alt="RSG Logo"
              style={{
                width: '38px',
                height: '38px',
                objectFit: 'contain',
                borderRadius: 'var(--radius-md)',
                filter: 'drop-shadow(0 2px 6px rgba(235,5,5,0.3))',
              }}
            />
            <div>
              <h1
                style={{
                  fontSize: '16px',
                  fontWeight: 800,
                  letterSpacing: '0.04em',
                  color: 'var(--color-text)',
                  margin: 0,
                  lineHeight: 1.1,
                }}
              >
                RSG PORTAL
              </h1>
              <span
                style={{
                  fontSize: '11px',
                  color: 'var(--color-text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                Region Security Guarding
              </span>
            </div>
          </div>

          <button
            onClick={() => setMobileMenuOpen(false)}
            className="mobile-close-btn"
            style={{
              display: 'none',
              color: 'var(--color-text-muted)',
              padding: '6px',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation Links */}
        <nav
          style={{
            flex: 1,
            padding: '16px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            overflowY: 'auto',
          }}
        >
          {menuItems.map((item) => {
            const hasChildren = Boolean(item.children && item.children.length > 0);
            const isOpen = Boolean(openMenus[item.key]);
            const active = isMainActive(item);

            return (
              <div key={item.key} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    position: 'relative',
                  }}
                >
                  <NavLink
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={() => (active ? 'active' : '')}
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '10px 14px',
                      borderRadius: 'var(--radius-md)',
                      fontSize: '14px',
                      fontWeight: active ? 600 : 500,
                      color: active ? 'var(--color-primary)' : 'var(--color-text-muted)',
                      backgroundColor: active ? 'var(--color-primary-muted)' : 'transparent',
                      borderLeft: active ? '4px solid var(--color-primary)' : '4px solid transparent',
                      transition: 'all var(--transition-fast)',
                      textDecoration: 'none',
                      minWidth: 0,
                    }}
                    onMouseEnter={(e) => {
                      if (!active) {
                        e.currentTarget.style.color = 'var(--color-text)';
                        e.currentTarget.style.backgroundColor = 'var(--color-surface-hover)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!active) {
                        e.currentTarget.style.color = 'var(--color-text-muted)';
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center' }}>{item.icon}</span>
                    <span
                      style={{
                        flex: 1,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.label}
                    </span>
                  </NavLink>

                  {hasChildren && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        toggleMenu(item.key);
                      }}
                      aria-label={isOpen ? `Collapse ${item.label} menu` : `Expand ${item.label} menu`}
                      title={isOpen ? `Collapse ${item.label}` : `Expand ${item.label}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '28px',
                        height: '28px',
                        borderRadius: 'var(--radius-sm)',
                        color: 'var(--color-text-muted)',
                        backgroundColor: 'transparent',
                        border: 'none',
                        cursor: 'pointer',
                        transition: 'all var(--transition-fast)',
                        marginLeft: '2px',
                        flexShrink: 0,
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.color = 'var(--color-text)';
                        e.currentTarget.style.backgroundColor = 'var(--color-primary-muted)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.color = 'var(--color-text-muted)';
                        e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                    </button>
                  )}
                </div>

                {/* Sub Items Dropdown (indented, smaller text, thin line on left) */}
                {hasChildren && isOpen && (
                  <div
                    style={{
                      marginLeft: '24px',
                      paddingLeft: '10px',
                      borderLeft: '1px solid var(--color-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px',
                      marginTop: '2px',
                      marginBottom: '4px',
                    }}
                  >
                    {item.children!.map((sub) => {
                      const subActive = isSubActive(sub.to);
                      return (
                        <NavLink
                          key={sub.to}
                          to={sub.to}
                          onClick={() => setMobileMenuOpen(false)}
                          className={() => (subActive ? 'active' : '')}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            padding: '7px 12px',
                            borderRadius: 'var(--radius-md)',
                            fontSize: '13px',
                            fontWeight: subActive ? 600 : 500,
                            color: subActive ? 'var(--color-primary)' : 'var(--color-text-muted)',
                            backgroundColor: subActive ? 'var(--color-primary-muted)' : 'transparent',
                            borderLeft: subActive ? '3px solid var(--color-primary)' : '3px solid transparent',
                            transition: 'all var(--transition-fast)',
                            textDecoration: 'none',
                          }}
                          onMouseEnter={(e) => {
                            if (!subActive) {
                              e.currentTarget.style.color = 'var(--color-text)';
                              e.currentTarget.style.backgroundColor = 'var(--color-surface-hover)';
                            }
                          }}
                          onMouseLeave={(e) => {
                            if (!subActive) {
                              e.currentTarget.style.color = 'var(--color-text-muted)';
                              e.currentTarget.style.backgroundColor = 'transparent';
                            }
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center' }}>{sub.icon}</span>
                          <span>{sub.label}</span>
                        </NavLink>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* User Card & Logout */}
        <div
          style={{
            padding: '16px',
            borderTop: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-bg-darker)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              marginBottom: '12px',
            }}
          >
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-text)',
              }}
            >
              <UserIcon size={18} />
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <div
                style={{
                  fontSize: '13px',
                  fontWeight: 600,
                  color: 'var(--color-text)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {user?.name || 'Manager'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-text-muted)' }}>
                {user?.role === 'admin'
                  ? 'System Administrator'
                  : user?.role === 'manager' || user?.managerial_access
                  ? 'Operations Manager'
                  : 'Supervisor'}
              </div>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            style={{ width: '100%', justifyContent: 'flex-start', marginBottom: '6px' }}
            leftIcon={<KeyRound size={16} />}
            onClick={() => {
              setPasswordModalOpen(true);
              setPasswordError(null);
              setPasswordSuccess(null);
              setCurrentPassword('');
              setNewPassword('');
              setConfirmPassword('');
            }}
          >
            Change Password
          </Button>

          <Button
            variant="ghost"
            size="sm"
            style={{ width: '100%', justifyContent: 'flex-start', color: 'var(--color-danger)' }}
            leftIcon={<LogOut size={16} />}
            onClick={handleLogout}
          >
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        style={{
          flex: 1,
          marginLeft: '260px',
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
        }}
        className="rsg-main-wrapper"
      >
        {/* Top Navbar */}
        <header
          style={{
            height: '64px',
            borderBottom: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-bg-sidebar)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 24px',
            position: 'sticky',
            top: 0,
            zIndex: 40,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="mobile-hamburger-btn"
              style={{
                display: 'none',
                color: 'var(--color-text)',
                padding: '6px',
                borderRadius: 'var(--radius-md)',
              }}
            >
              <Menu size={22} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span
                style={{
                  display: 'inline-block',
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: 'var(--color-success)',
                  boxShadow: '0 0 8px var(--color-success)',
                }}
              />
              <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-text-muted)' }}>
                RSG Live System Active
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div
              style={{
                padding: '4px 10px',
                borderRadius: 'var(--radius-full)',
                backgroundColor: 'var(--color-surface)',
                border: '1px solid var(--color-border)',
                fontSize: '12px',
                color: 'var(--color-text-muted)',
              }}
            >
              UTC Operational Clock
            </div>
            <ThemeToggle />
          </div>
        </header>

        {/* Page Content */}
        <main
          style={{
            flex: 1,
            padding: '28px',
            overflowY: 'auto',
            backgroundColor: 'var(--color-bg)',
          }}
        >
          <Outlet />
        </main>
      </div>

      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes scaleIn {
          from { transform: scale(0.95); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }

        @media (max-width: 1024px) {
          .rsg-sidebar {
            transform: translateX(-100%);
          }
          .rsg-sidebar.open {
            transform: translateX(0);
          }
          .rsg-main-wrapper {
            margin-left: 0 !important;
          }
          .mobile-hamburger-btn {
            display: inline-flex !important;
          }
          .mobile-close-btn {
            display: inline-flex !important;
          }
        }
      `}</style>

      {/* Change Password Modal */}
      <Modal
        isOpen={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        title="Change Account Password"
        maxWidth="460px"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <Button
              variant="ghost"
              onClick={() => setPasswordModalOpen(false)}
              disabled={isChangingPassword}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleChangePassword}
              isLoading={isChangingPassword}
            >
              Update Password
            </Button>
          </div>
        }
      >
        <form
          onSubmit={handleChangePassword}
          style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
        >
          {passwordError && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-danger-bg)',
                border: '1px solid var(--color-danger)',
                color: 'var(--color-danger)',
                fontSize: '13px',
                lineHeight: 1.4,
              }}
            >
              {passwordError}
            </div>
          )}

          {passwordSuccess && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--color-success-bg)',
                border: '1px solid var(--color-success)',
                color: 'var(--color-success)',
                fontSize: '13px',
                lineHeight: 1.4,
              }}
            >
              {passwordSuccess}
            </div>
          )}

          <Input
            label="Current Password *"
            type="password"
            placeholder="Enter current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />

          <Input
            label="New Password (min 6 characters) *"
            type="password"
            placeholder="Enter new password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />

          <Input
            label="Confirm New Password *"
            type="password"
            placeholder="Re-enter new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
        </form>
      </Modal>
    </div>
  );
};
