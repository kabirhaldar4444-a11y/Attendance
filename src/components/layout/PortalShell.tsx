'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Users,
  ShieldCheck,
  Building2,
  CalendarCheck,
  CalendarOff,
  FileBarChart2,
  Settings,
  ScrollText,
  UserCircle,
  History,
  Bell,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Clock,
  KeyRound,
  Mail,
  Phone,
  MapPin,
} from 'lucide-react';
import { useToast } from '@/components/ui/ToastProvider';
import { ThemeToggleButton } from '@/components/ui/ThemeToggleButton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { AppRole, AuthSessionUser, NotificationItem } from '@/types/database';

export interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
}

const ROLE_NAV_MAP: Record<AppRole, NavItem[]> = {
  superadmin: [
    { label: 'Dashboard', href: '/superadmin/dashboard', icon: <LayoutDashboard size={18} /> },
    { label: 'Employees', href: '/superadmin/employees', icon: <Users size={18} /> },
    { label: 'Admins', href: '/superadmin/admins', icon: <ShieldCheck size={18} /> },
    { label: 'Departments', href: '/superadmin/departments', icon: <Building2 size={18} /> },
    { label: 'Attendance', href: '/superadmin/attendance', icon: <CalendarCheck size={18} /> },
    { label: 'Leaves', href: '/superadmin/leaves', icon: <CalendarOff size={18} /> },
    { label: 'Reports', href: '/superadmin/reports', icon: <FileBarChart2 size={18} /> },
    { label: 'Settings', href: '/superadmin/settings', icon: <Settings size={18} /> },
    { label: 'Audit Logs', href: '/superadmin/audit-logs', icon: <ScrollText size={18} /> },
    { label: 'Profile', href: '/superadmin/profile', icon: <UserCircle size={18} /> },
  ],
  admin: [
    { label: 'Dashboard', href: '/admin/dashboard', icon: <LayoutDashboard size={18} /> },
    { label: 'Employees', href: '/admin/employees', icon: <Users size={18} /> },
    { label: 'Departments', href: '/admin/departments', icon: <Building2 size={18} /> },
    { label: 'Attendance', href: '/admin/attendance', icon: <CalendarCheck size={18} /> },
    { label: 'Shifts', href: '/admin/shifts', icon: <Clock size={18} /> },
    { label: 'Leaves', href: '/admin/leaves', icon: <CalendarOff size={18} /> },
    { label: 'Reports', href: '/admin/reports', icon: <FileBarChart2 size={18} /> },
    { label: 'Profile', href: '/admin/profile', icon: <UserCircle size={18} /> },
  ],
  staff: [
    { label: 'Dashboard', href: '/staff/dashboard', icon: <LayoutDashboard size={18} /> },
    { label: 'Employees', href: '/staff/employees', icon: <Users size={18} /> },
    { label: 'Attendance', href: '/staff/attendance', icon: <CalendarCheck size={18} /> },
    { label: 'Profile', href: '/staff/profile', icon: <UserCircle size={18} /> },
  ],
  employee: [
    { label: 'Dashboard', href: '/employee/dashboard', icon: <LayoutDashboard size={18} /> },
    { label: 'Attendance', href: '/employee/attendance', icon: <Clock size={18} /> },
    { label: 'Leave', href: '/employee/leave', icon: <CalendarOff size={18} /> },
    { label: 'History', href: '/employee/history', icon: <History size={18} /> },
    { label: 'Profile', href: '/employee/profile', icon: <UserCircle size={18} /> },
  ],
};

export function PortalShell({
  user,
  children,
}: {
  user: AuthSessionUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileDetails, setProfileDetails] = useState<{
    phone?: string | null;
    address?: string | null;
    employeeCode?: string | null;
    designation?: string | null;
    departmentName?: string | null;
    shiftName?: string | null;
    branchLocation?: string | null;
  } | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loggingOut, setLoggingOut] = useState(false);

  const navItems = ROLE_NAV_MAP[user.role] ?? [];
  const profileHref = `/${user.role}/profile`;
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  useEffect(() => {
    setMobileOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  const handleToggleProfileMenu = () => {
    setNotifOpen(false);
    const nextOpen = !profileOpen;
    setProfileOpen(nextOpen);
    if (nextOpen && !profileDetails) {
      fetch('/api/profile', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d) return;
          setProfileDetails({
            phone: d.profile?.phone ?? null,
            address: d.profile?.address ?? null,
            employeeCode: d.employee?.employee_code ?? null,
            designation: d.employee?.designation ?? null,
            departmentName: d.employee?.departments?.name ?? user.departmentName ?? null,
            shiftName: d.employee?.shifts?.name ?? null,
            branchLocation: d.employee?.branch_location ?? null,
          });
        })
        .catch(() => {});
    }
  };

  useEffect(() => {
    let active = true;
    fetch('/api/notifications')
      .then((res) => (res.ok ? res.json() : { notifications: [] }))
      .then((data) => {
        if (active && Array.isArray(data.notifications)) {
          setNotifications(data.notifications);
        }
      })
      .catch(() => {});

    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`portal-realtime-${user.userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${user.userId}`,
        },
        (payload: { new: NotificationItem }) => {
          const item = payload.new;
          setNotifications((prev) => [item, ...prev].slice(0, 20));
          toast({ title: item.title, description: item.message, type: 'info' });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance' },
        () => {
          if (user.role === 'superadmin' || user.role === 'admin' || user.role === 'staff') {
            router.refresh();
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [user.userId, user.role, router, toast]);

  const handleMarkAllRead = async () => {
    await fetch('/api/notifications', { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  const initials = (user.fullName || user.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="liquid-stage">
      <div className="app-shell">
        {mobileOpen && (
          <div
            onClick={() => setMobileOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(28, 56, 84, 0.36)',
              zIndex: 35,
            }}
          />
        )}

        <aside
          className={`app-sidebar ${collapsed ? 'collapsed' : ''} ${
            mobileOpen ? 'mobile-open' : ''
          }`}
        >
          <div
            style={{
              padding: '0.85rem 1rem 0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Link
              href={navItems[0]?.href ?? '/'}
              style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}
            >
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  background: 'var(--accent-aqua)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: '0.82rem',
                  flexShrink: 0,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                PA
              </div>
              {!collapsed && (
                <span style={{ fontWeight: 800, fontSize: '0.96rem', letterSpacing: '-0.02em' }}>
                  PulseAttend
                </span>
              )}
            </Link>

            <button
              type="button"
              className="btn-ghost hide-sm"
              onClick={() => setCollapsed((c) => !c)}
              aria-label="Toggle sidebar"
              style={{ border: 'none', borderRadius: 8, padding: 6, cursor: 'pointer' }}
            >
              {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
            </button>

            <button
              type="button"
              className="btn-ghost mobile-only"
              onClick={() => setMobileOpen(false)}
              aria-label="Close sidebar"
              style={{ border: 'none', borderRadius: 8, padding: 6, cursor: 'pointer' }}
            >
              <X size={18} />
            </button>
          </div>

          {/* Centered Avatar Profile (Demo Template Style) */}
          {!collapsed && (
            <div className="sidebar-profile-card">
              <div className="sidebar-avatar">{initials}</div>
              <div style={{ fontWeight: 800, fontSize: '0.95rem', marginTop: 2 }}>
                {user.fullName || user.email}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                {user.departmentName || 'Organization Wide'}
              </div>
              <StatusBadge value={user.role} />
            </div>
          )}

          <nav
            style={{
              flex: 1,
              padding: '0.65rem 0.85rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.32rem',
              overflowY: 'auto',
            }}
          >
            {navItems.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nav-link ${isActive ? 'active' : ''}`}
                  title={collapsed ? item.label : undefined}
                >
                  <span style={{ flexShrink: 0, display: 'inline-flex', color: isActive ? 'var(--accent-secondary)' : 'var(--accent-primary)' }}>
                    {item.icon}
                  </span>
                  {!collapsed && <span>{item.label}</span>}
                </Link>
              );
            })}
          </nav>

          <div
            style={{
              padding: '0.85rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.65rem',
            }}
          >
            {!collapsed && (
              <div className="sidebar-promo-pill">
                <div style={{ fontSize: '0.78rem', fontWeight: 700, lineHeight: 1.3 }}>
                  JWT + Redis
                  <div style={{ fontSize: '0.7rem', fontWeight: 500, opacity: 0.92 }}>
                    RBAC Shield Active
                  </div>
                </div>
                <ShieldCheck size={24} />
              </div>
            )}

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleLogout}
              disabled={loggingOut}
              style={{ width: '100%' }}
            >
              <LogOut size={15} />
              {!collapsed && <span>{loggingOut ? 'Signing out...' : 'Sign Out'}</span>}
            </button>
          </div>
        </aside>

        <div className="app-main">
          <header className="app-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm mobile-only"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation"
              >
                <Menu size={18} />
              </button>
              <div style={{ minWidth: 0 }}>
                <div className="hide-sm" style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>
                  {user.role} Workspace
                </div>
                <div style={{ fontSize: '1rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  Welcome back, {user.fullName || user.email}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', position: 'relative', flexShrink: 0 }}>
              <div className="hide-sm"><ThemeToggleButton /></div>
              <div className="mobile-only"><ThemeToggleButton compact /></div>

              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => {
                  setProfileOpen(false);
                  setNotifOpen((o) => !o);
                }}
                aria-label="Notifications"
                style={{ position: 'relative' }}
              >
                <Bell size={16} />
                {unreadCount > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -5,
                      right: -5,
                      minWidth: 18,
                      height: 18,
                      borderRadius: 999,
                      background: 'var(--danger)',
                      color: '#fff',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 4px',
                    }}
                  >
                    {unreadCount}
                  </span>
                )}
              </button>

              {/* Top Navbar Profile Details Button */}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleToggleProfileMenu}
                aria-label="Open profile details"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.28rem 0.65rem 0.28rem 0.35rem',
                  borderRadius: 999,
                }}
              >
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    background: 'var(--accent-primary)',
                    color: '#fff',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {initials}
                </span>
                <span className="hide-sm" style={{ textAlign: 'left', lineHeight: 1.15 }}>
                  <span style={{ display: 'block', fontSize: '0.79rem', fontWeight: 700, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {user.fullName || 'Profile'}
                  </span>
                  <span style={{ display: 'block', fontSize: '0.66rem', color: 'var(--text-secondary)', textTransform: 'capitalize' }}>
                    {user.role}
                  </span>
                </span>
                <ChevronDown size={14} />
              </button>

              {profileOpen && (
                <div
                  className="glass-panel"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 10px)',
                    width: 330,
                    maxWidth: '92vw',
                    padding: '1rem',
                    zIndex: 55,
                    background: 'var(--glass-bg-elevated)',
                    boxShadow: 'var(--shadow-lg)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.85rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 14,
                        background: 'var(--accent-primary)',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: '0.96rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {initials}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, fontSize: '0.94rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {user.fullName || user.email}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Mail size={11} /> {user.email}
                      </div>
                    </div>
                    <StatusBadge value={user.role} />
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '0.55rem',
                      padding: '0.7rem',
                      borderRadius: 12,
                      background: 'var(--glass-bg)',
                      border: '1px solid var(--glass-border)',
                      fontSize: '0.78rem',
                    }}
                  >
                    <div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', display: 'flex', alignItems: 'center', gap: 3 }}>
                        <Building2 size={11} /> Department
                      </div>
                      <div style={{ fontWeight: 600 }}>
                        {profileDetails?.departmentName || user.departmentName || 'Organization Wide'}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>Employee ID</div>
                      <div style={{ fontWeight: 600 }}>
                        {profileDetails?.employeeCode || 'System Account'}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>Designation</div>
                      <div style={{ fontWeight: 600 }}>
                        {profileDetails?.designation || (user.role === 'superadmin' ? 'Super Admin' : '—')}
                      </div>
                    </div>
                    <div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', display: 'flex', alignItems: 'center', gap: 3 }}>
                        <Phone size={11} /> Phone
                      </div>
                      <div style={{ fontWeight: 600 }}>
                        {profileDetails?.phone || 'Not set'}
                      </div>
                    </div>
                    {(profileDetails?.branchLocation || profileDetails?.shiftName) && (
                      <>
                        <div>
                          <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem', display: 'flex', alignItems: 'center', gap: 3 }}>
                            <MapPin size={11} /> Branch
                          </div>
                          <div style={{ fontWeight: 600 }}>{profileDetails?.branchLocation || 'HQ'}</div>
                        </div>
                        <div>
                          <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>Shift</div>
                          <div style={{ fontWeight: 600 }}>{profileDetails?.shiftName || 'Standard'}</div>
                        </div>
                      </>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    <Link
                      href={profileHref}
                      className="btn btn-primary btn-sm"
                      onClick={() => setProfileOpen(false)}
                      style={{ justifyContent: 'center' }}
                    >
                      <UserCircle size={15} /> Enter / Edit Profile Details
                    </Link>
                    <div style={{ display: 'flex', gap: '0.45rem' }}>
                      <Link
                        href={`${profileHref}#password`}
                        className="btn btn-secondary btn-sm"
                        onClick={() => setProfileOpen(false)}
                        style={{ flex: 1, justifyContent: 'center' }}
                      >
                        <KeyRound size={14} /> Change Password
                      </Link>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={handleLogout}
                        disabled={loggingOut}
                      >
                        <LogOut size={14} /> Sign Out
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {notifOpen && (
                <div
                  className="glass-panel"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 10px)',
                    width: 340,
                    maxWidth: '90vw',
                    maxHeight: 400,
                    overflowY: 'auto',
                    padding: '0.85rem',
                    zIndex: 50,
                    background: 'var(--glass-bg-elevated)',
                    boxShadow: 'var(--shadow-lg)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                    <strong style={{ fontSize: '0.88rem' }}>Notifications</strong>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={handleMarkAllRead}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  {notifications.length === 0 ? (
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0.75rem 0' }}>
                      No notifications yet.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {notifications.map((n) => (
                        <div
                          key={n.id}
                          style={{
                            padding: '0.6rem 0.7rem',
                            borderRadius: 10,
                            background: n.is_read ? 'transparent' : 'var(--info-bg)',
                            border: '1px solid var(--glass-border)',
                          }}
                        >
                          <div style={{ fontWeight: 600, fontSize: '0.82rem' }}>{n.title}</div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{n.message}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </header>

          <main className="app-content">{children}</main>
        </div>
      </div>
    </div>
  );
}

