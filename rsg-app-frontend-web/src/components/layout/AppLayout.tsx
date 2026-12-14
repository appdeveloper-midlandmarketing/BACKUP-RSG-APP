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
  PoundSterling,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { Input } from '../common/Input';
import { api } from '../../api/client';
import { ThemeToggle } from '../../features/theme-switcher';
import { NotificationBell } from '../../features/notifications';
import { getPluginNavItems, type NavRole } from '../../plugins';
import { getRealUserName, getUserRoleLabel } from '../../utils/userName';
import rsgLogo from '/RSG logo.png';

const OPEN_GROUP_STORAGE_KEY = 'rsg_sidebar_open_group';

interface SubNavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  roles?: NavRole[];
}

type SidebarEntry =
  | {
      kind: 'link';
      key: string;
      to: string;
      label: string;
      icon: React.ReactNode;
    }
  | {
      kind: 'group';
      key: string;
      label: string;
      icon: React.ReactNode;
      children: SubNavItem[];
    };

const isSubActive = (to: string, pathname: string): boolean => {
  if (to === '/shifts') {
    return (
      (pathname === '/shifts' || pathname.startsWith('/shifts/')) &&
      !pathname.startsWith('/shifts/history')
    );
  }
  if (to === '/shifts/history') {
    return pathname === '/shifts/history' || pathname.startsWith('/shifts/history/');
  }
  if (to === '/payroll/periods') {
    return (
      pathname === '/payroll' ||
      pathname === '/payroll/periods' ||
      pathname.startsWith('/payroll/periods/')
    );
  }
  return pathname === to || pathname.startsWith(`${to}/`);
};

const isTopLinkActive = (to: string, pathname: string): boolean => {
  if (to === '/dashboard') {
    return pathname === '/dashboard' || pathname === '/';
  }
  return pathname === to || pathname.startsWith(`${to}/`);
};

export const AppLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isVisibleForRole = (roles?: NavRole[]): boolean => {
    if (!roles || roles.length === 0) return true;
    return Boolean(user?.role && roles.includes(user.role));
  };

  // Build ordered sidebar groups and top-level links from core + plugin registry
  const sidebarEntries: SidebarEntry[] = (() => {
    const clientsGroup: Extract<SidebarEntry, { kind: 'group' }> = {
      kind: 'group',
      key: 'clients',
      label: 'Clients',
      icon: <Briefcase size={20} />,
      children: [
        { to: '/clients', label: 'Client Details', icon: <Briefcase size={16} /> },
        { to: '/branches', label: 'Branches', icon: <Building2 size={16} /> },
      ],
    };

    const employeesGroup: Extract<SidebarEntry, { kind: 'group' }> = {
      kind: 'group',
      key: 'employees',
      label: 'Employees',
      icon: <Users size={20} />,
      children: [
        { to: '/employees', label: 'Employee Details', icon: <Users size={16} /> },
        { to: '/attendance', label: 'Attendance', icon: <Clock size={16} /> },
      ],
    };

    const shiftsGroup: Extract<SidebarEntry, { kind: 'group' }> = {
      kind: 'group',
      key: 'shifts',
      label: 'Shifts',
      icon: <CalendarDays size={20} />,
      children: [
        { to: '/shifts', label: 'Shifts & Rota', icon: <CalendarDays size={16} /> },
        { to: '/shifts/history', label: 'History', icon: <History size={16} /> },
      ],
    };

    const payrollGroup: Extract<SidebarEntry, { kind: 'group' }> = {
      kind: 'group',
      key: 'payroll',
      label: 'Payroll',
      icon: <PoundSterling size={20} />,
      children: [],
    };

    const groupMap: Record<string, Extract<SidebarEntry, { kind: 'group' }>> = {
      clients: clientsGroup,
      employees: employeesGroup,
      shifts: shiftsGroup,
      payroll: payrollGroup,
    };

    const topLevelPlugins: SidebarEntry[] = [];

    for (const item of getPluginNavItems()) {
      if (!isVisibleForRole(item.roles)) continue;

      const targetGroup = item.group ? groupMap[item.group] : undefined;

      if (targetGroup) {
        if (item.children && item.children.length > 0) {
          if (item.icon && targetGroup.children.length === 0) {
            targetGroup.icon = item.icon;
          }
          for (const sub of item.children) {
            if (!isVisibleForRole(sub.roles)) continue;
            targetGroup.children.push({
              to: sub.to,
              label: sub.label,
              icon: sub.icon || <ChevronRight size={16} />,
              roles: sub.roles,
            });
          }
        } else {
          targetGroup.children.push({
            to: item.to,
            label: item.label,
            icon: item.icon || <ChevronRight size={16} />,
            roles: item.roles,
          });
        }
      } else if (item.children && item.children.length > 0) {
        // Plugin with its own children and no matching predefined group -> top-level accordion group
        const visibleChildren: SubNavItem[] = item.children
          .filter((sub) => isVisibleForRole(sub.roles))
          .map((sub) => ({
            to: sub.to,
            label: sub.label,
            icon: sub.icon || <ChevronRight size={16} />,
            roles: sub.roles,
          }));
        if (visibleChildren.length > 0) {
          topLevelPlugins.push({
            kind: 'group',
            key: item.key,
            label: item.label,
            icon: item.icon || <Sparkles size={20} />,
            children: visibleChildren,
          });
        }
      } else {
        // Top-level plugin item (or fallback when plugin names an unknown group)
        topLevelPlugins.push({
          kind: 'link',
          key: item.key,
          to: item.to,
          label: item.label,
          icon: item.icon || <Sparkles size={20} />,
        });
      }
    }

    const ordered: SidebarEntry[] = [
      {
        kind: 'link',
        key: 'dashboard',
        to: '/dashboard',
        label: 'Dashboard',
        icon: <LayoutDashboard size={20} />,
      },
      clientsGroup,
      employeesGroup,
      shiftsGroup,
      payrollGroup,
      {
        kind: 'link',
        key: 'patrol',
        to: '/patrol',
        label: 'Patrol QRs & Logs',
        icon: <QrCode size={20} />,
      },
      {
        kind: 'link',
        key: 'alerts',
        to: '/alerts',
        label: 'Alerts Queue',
        icon: <AlertTriangle size={20} />,
      },
      {
        kind: 'link',
        key: 'live-map',
        to: '/live-map',
        label: 'Live Map',
        icon: <Map size={20} />,
      },
      ...topLevelPlugins,
    ];

    // Hide any group that has no visible sub-items for the current user / enabled plugins
    return ordered.filter((entry) => entry.kind === 'link' || entry.children.length > 0);
  })();

  const activeGroupKey =
    sidebarEntries.find(
      (entry): entry is Extract<SidebarEntry, { kind: 'group' }> =>
        entry.kind === 'group' &&
        entry.children.some((sub) => isSubActive(sub.to, location.pathname))
    )?.key ?? null;

  const [openGroup, setOpenGroup] = useState<string | null>(() => activeGroupKey);

  // Sync accordion state when route changes (click, typed URL, Back button, refresh)
  useEffect(() => {
    setOpenGroup(activeGroupKey);
    try {
      if (activeGroupKey) {
        localStorage.setItem(OPEN_GROUP_STORAGE_KEY, activeGroupKey);
      } else {
        localStorage.removeItem(OPEN_GROUP_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [location.pathname, activeGroupKey]);

  const toggleGroup = (key: string) => {
    setOpenGroup((prev) => {
      const next = prev === key ? null : key;
      try {
        if (next) {
          localStorage.setItem(OPEN_GROUP_STORAGE_KEY, next);
        } else {
          localStorage.removeItem(OPEN_GROUP_STORAGE_KEY);
        }
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const closeAllGroups = () => {
    setOpenGroup(null);
    try {
      localStorage.removeItem(OPEN_GROUP_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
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
            minHeight: '64px',
            padding: '13px 20px',
            borderBottom: '1px solid var(--color-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            <img
              src={rsgLogo}
              alt="RSG Logo"
              style={{
                width: '36px',
                height: '36px',
                objectFit: 'contain',
                borderRadius: 'var(--radius-md)',
                filter: 'drop-shadow(0 2px 6px rgba(235,5,5,0.3))',
                flexShrink: 0,
              }}
            />
            <h1
              style={{
                fontSize: '16px',
                fontWeight: 800,
                letterSpacing: '0.04em',
                color: 'var(--color-text)',
                margin: 0,
                lineHeight: 1,
                whiteSpace: 'nowrap',
              }}
            >
              RSG PORTAL
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="mobile-close-btn"
            aria-label="Close navigation menu"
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
          {sidebarEntries.map((entry) => {
            if (entry.kind === 'link') {
              const active = isTopLinkActive(entry.to, location.pathname);
              return (
                <NavLink
                  key={entry.key}
                  to={entry.to}
                  onClick={() => {
                    closeAllGroups();
                    setMobileMenuOpen(false);
                  }}
                  className={() => (active ? 'active' : '')}
                  style={{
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
                  <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>{entry.icon}</span>
                  <span
                    style={{
                      flex: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {entry.label}
                  </span>
                </NavLink>
              );
            }

            const isOpen = openGroup === entry.key;
            const hasActiveChild = activeGroupKey === entry.key;

            return (
              <div key={entry.key} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <button
                  type="button"
                  onClick={() => toggleGroup(entry.key)}
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${entry.label} menu`}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '14px',
                    fontWeight: hasActiveChild ? 600 : 500,
                    color: hasActiveChild ? 'var(--color-text)' : 'var(--color-text-muted)',
                    backgroundColor: hasActiveChild ? 'var(--color-primary-muted)' : 'transparent',
                    borderLeft: hasActiveChild
                      ? '4px solid var(--color-primary-border)'
                      : '4px solid transparent',
                    transition: 'all var(--transition-fast)',
                    textAlign: 'left',
                    cursor: 'pointer',
                    minWidth: 0,
                  }}
                  onMouseEnter={(e) => {
                    if (!hasActiveChild) {
                      e.currentTarget.style.color = 'var(--color-text)';
                      e.currentTarget.style.backgroundColor = 'var(--color-surface-hover)';
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!hasActiveChild) {
                      e.currentTarget.style.color = 'var(--color-text-muted)';
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }
                  }}
                >
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      flexShrink: 0,
                      color: hasActiveChild ? 'var(--color-primary)' : 'inherit',
                    }}
                  >
                    {entry.icon}
                  </span>
                  <span
                    style={{
                      flex: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {entry.label}
                  </span>
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      flexShrink: 0,
                      color: hasActiveChild ? 'var(--color-text)' : 'var(--color-text-muted)',
                    }}
                  >
                    {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </span>
                </button>

                {/* Sub Items (indented, smaller text, thin line on left) */}
                {isOpen && (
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
                    {entry.children.map((sub) => {
                      const subActive = isSubActive(sub.to, location.pathname);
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
                            borderLeft: subActive
                              ? '3px solid var(--color-primary)'
                              : '3px solid transparent',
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
                          <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                            {sub.icon}
                          </span>
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {sub.label}
                          </span>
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
            {(() => {
              const realName = getRealUserName(user?.name);
              const roleLabel = getUserRoleLabel(user?.role, user?.managerial_access);
              const primaryLine = realName ?? roleLabel;
              const secondaryLine = realName ? roleLabel : user?.email || null;
              return (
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
                    title={primaryLine}
                  >
                    {primaryLine}
                  </div>
                  {secondaryLine && (
                    <div
                      style={{
                        fontSize: '11px',
                        color: 'var(--color-text-muted)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={secondaryLine}
                    >
                      {secondaryLine}
                    </div>
                  )}
                </div>
              );
            })()}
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

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <NotificationBell />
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
