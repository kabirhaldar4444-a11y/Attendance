'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Users,
  UserCheck,
  UserX,
  CalendarOff,
  ShieldCheck,
  Zap,
  UserPlus,
  Coffee,
  CalendarHeart,
  Check,
  X,
} from 'lucide-react';
import { StatCard } from './StatCard';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Skeleton } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/ToastProvider';
import type { AppRole } from '@/types/database';

const DashboardCharts = dynamic(
  () => import('./DashboardCharts').then((m) => m.DashboardCharts),
  {
    ssr: false,
    loading: () => (
      <div className="grid-2">
        <Skeleton height={310} />
        <Skeleton height={310} />
      </div>
    ),
  }
);

interface DashboardPayload {
  supabaseConfigured?: boolean;
  bootstrapMode?: boolean;
  bootstrapReason?: 'missing_env_vars' | 'schema_or_auth_missing';
  todayHoliday?: { isHoliday: boolean; isSunday: boolean; name: string | null };
  stats: {
    totalEmployees: number;
    totalAdmins: number;
    totalDepartments: number;
    presentToday: number;
    absentToday: number;
    onLeaveToday: number;
    lateToday: number;
    onBreakNow?: number;
    attendancePct: number;
    pendingLeaves: number;
    pendingOnboarding: number;
  };
  pieDistribution?: { name: string; value: number; color: string }[];
  hoverDetails?: {
    presentList: string[];
    lateList: string[];
    leaveList: string[];
    breakList: { name: string; start: string; end: string | null; duration: number }[];
  };
  trend: { date: string; present: number; late: number; leave: number }[];
  deptBreakdown: {
    id: string;
    name: string;
    code: string;
    totalEmployees: number;
    presentToday: number;
    rate: number;
  }[];
  pendingAttendanceApprovals?: {
    id: string;
    employeeId: string;
    employeeProfileId: string | null;
    employeeName: string;
    employeeCode: string;
    departmentName: string;
    workDate: string;
    checkInAt: string | null;
    status: string;
  }[];
  cacheHit?: boolean;
  redis?: { connected: boolean; mode: string; latencyMs: number | null };
}

export function OrgDashboardView({ role }: { role: AppRole }) {
  const { toast } = useToast();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const loadDashboard = async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/dashboard', { cache: 'no-store', signal });
      const payload = res.ok ? await res.json() : null;
      setData(payload);
    } catch {
      // ignore abort
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void import('./DashboardCharts');
    const controller = new AbortController();
    loadDashboard(controller.signal);
    return () => controller.abort();
  }, []);

  const handleAttendanceDecision = async (
    attendanceId: string,
    employeeProfileId: string | null,
    decision: 'approved' | 'rejected'
  ) => {
    setReviewingId(attendanceId);
    try {
      const res = await fetch('/api/attendance/approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attendanceId, employeeProfileId, decision }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast({ title: 'Action failed', description: json.error, type: 'error' });
        return;
      }
      toast({
        title: decision === 'approved' ? 'Attendance Accepted' : 'Attendance Rejected',
        description: 'Employee has been notified immediately.',
        type: decision === 'approved' ? 'success' : 'warning',
      });
      loadDashboard();
    } finally {
      setReviewingId(null);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div className="grid-stats">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} height={118} />
          ))}
        </div>
        <div className="grid-2">
          <Skeleton height={310} />
          <Skeleton height={310} />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="glass-card">
        Unable to load dashboard telemetry. Check your Supabase connection in `.env.local`.
      </div>
    );
  }

  const {
    stats,
    trend,
    deptBreakdown,
    pieDistribution = [],
    hoverDetails,
    todayHoliday,
    pendingAttendanceApprovals = [],
    redis,
    cacheHit,
  } = data;
  const basePath = `/${role}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {(data.supabaseConfigured === false || data.bootstrapMode) && (
        <div
          className="glass-panel"
          style={{
            padding: '0.9rem 1.15rem',
            borderColor: 'var(--warning)',
            background: 'var(--warning-bg)',
            fontSize: '0.86rem',
            fontWeight: 600,
          }}
        >
          {data.supabaseConfigured === false || data.bootstrapReason === 'missing_env_vars' ? (
            <>
              Signed in via Super Admin local bootstrap mode because Supabase environment variables are missing on this server. Add <code>NEXT_PUBLIC_SUPABASE_URL</code>, <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, <code>JWT_ACCESS_SECRET</code>, and <code>JWT_REFRESH_SECRET</code> in your hosting provider&apos;s Environment Variables (or <code>.env.local</code> locally), then redeploy.
            </>
          ) : (
            <>
              Signed in via Super Admin local bootstrap mode. Supabase keys are configured, but <code>supabase/master_schema.sql</code> has not initialized <code>superadmin@pulseattend.local</code> yet. Run <code>supabase/master_schema.sql</code> in Supabase SQL Editor, then sign out and sign in again.
            </>
          )}
        </div>
      )}

      {todayHoliday?.isHoliday && (
        <div
          className="glass-prism-aqua"
          style={{
            padding: '0.85rem 1.15rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.65rem',
            fontWeight: 600,
            fontSize: '0.88rem',
          }}
        >
          <CalendarHeart size={18} />
          <span>
            Holiday Notice: Today is <strong>{todayHoliday.name}</strong>. Employees signing in today are prompted before marking holiday work.
          </span>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 800 }}>
            {role === 'superadmin'
              ? 'Executive Organization Overview'
              : role === 'admin'
              ? 'Administrative Operations Dashboard'
              : 'Department Staff Overview'}
          </h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Hover any 3D card for live workforce breakdowns · Real-time graphs & pie analytics
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span className={`badge ${redis?.connected ? 'badge-success' : 'badge-warning'}`}>
            <Zap size={12} />
            {redis?.connected
              ? `Redis ${redis.latencyMs ?? 0}ms · ${cacheHit ? 'HIT' : 'FRESH'}`
              : `Fast Cache · ${cacheHit ? 'HIT' : 'FRESH'}`}
          </span>
          {(role === 'superadmin' || role === 'admin') && stats.pendingOnboarding > 0 && (
            <Link href={`${basePath}/employees?tab=pending`} className="badge badge-warning">
              <UserPlus size={12} /> {stats.pendingOnboarding} Pending Assignment
            </Link>
          )}
        </div>
      </div>

      {/* 3D Hover Cards with Live Breakdown Popovers */}
      <div className="grid-stats">
        <StatCard
          label="Active Employees"
          value={stats.totalEmployees}
          hint={`${stats.totalDepartments} departments · Hover for details`}
          icon={<Users size={18} />}
          tone="info"
          hoverTitle="Department Headcount"
          hoverContent={
            deptBreakdown.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>No departments active yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.8rem' }}>
                {deptBreakdown.slice(0, 5).map((d) => (
                  <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{d.name}</span>
                    <strong>{d.totalEmployees}</strong>
                  </div>
                ))}
              </div>
            )
          }
        />

        <StatCard
          label="Present Today"
          value={stats.presentToday}
          hint={`${stats.attendancePct}% rate · Hover for names`}
          icon={<UserCheck size={18} />}
          tone="success"
          hoverTitle="Present Breakdown"
          hoverContent={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>On Time:</span>
                <strong>{Math.max(0, stats.presentToday - stats.lateToday)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Late Arrivals:</span>
                <strong>{stats.lateToday}</strong>
              </div>
              {hoverDetails?.presentList?.length ? (
                <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
                  Recent: {hoverDetails.presentList.join(', ')}
                </div>
              ) : (
                <div style={{ color: 'var(--text-muted)' }}>No check-ins recorded yet today.</div>
              )}
            </div>
          }
        />

        <StatCard
          label="Absent Today"
          value={stats.absentToday}
          hint={`${stats.lateToday} late arrivals · Hover for rate`}
          icon={<UserX size={18} />}
          tone="danger"
          hoverTitle="Absence & Lateness"
          hoverContent={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Unmarked / Absent:</span>
                <strong>{stats.absentToday}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Late Today:</span>
                <strong>{stats.lateToday}</strong>
              </div>
              {hoverDetails?.lateList?.length ? (
                <div style={{ color: 'var(--text-secondary)' }}>Late: {hoverDetails.lateList.join(', ')}</div>
              ) : null}
            </div>
          }
        />

        <StatCard
          label="On Leave / Pending"
          value={`${stats.onLeaveToday} / ${stats.pendingLeaves}`}
          hint="Hover for leave details"
          icon={<CalendarOff size={18} />}
          tone="warning"
          hoverTitle="Leave Summary"
          hoverContent={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Approved Leave Today:</span>
                <strong>{stats.onLeaveToday}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Pending Requests:</span>
                <strong>{stats.pendingLeaves}</strong>
              </div>
              {hoverDetails?.leaveList?.length ? (
                <div style={{ color: 'var(--text-secondary)' }}>On Leave: {hoverDetails.leaveList.join(', ')}</div>
              ) : null}
            </div>
          }
        />

        <StatCard
          label="On Break Now"
          value={stats.onBreakNow ?? 0}
          hint="1-hr flexible break · Hover for times"
          icon={<Coffee size={18} />}
          tone="purple"
          hoverTitle="Today's Break Windows"
          hoverContent={
            hoverDetails?.breakList?.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.78rem' }}>
                {hoverDetails.breakList.map((b, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <span>{b.name}</span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {new Date(b.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      {b.end ? `–${new Date(b.end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ' (Active)'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>No breaks taken yet today.</div>
            )
          }
        />

        {role === 'superadmin' && (
          <StatCard
            label="Administrators"
            value={stats.totalAdmins}
            hint="Super Admin & Admin accounts"
            icon={<ShieldCheck size={18} />}
            tone="info"
          />
        )}
      </div>

      <DashboardCharts trend={trend} deptBreakdown={deptBreakdown} pieDistribution={pieDistribution} />

      {(role === 'superadmin' || role === 'admin') && (
        <div className="glass-card" style={{ padding: 0 }}>
          <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--glass-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
                Pending Attendance Approvals (Accept / Reject)
              </h3>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                Review self check-ins from employees and notify them of acceptance
              </span>
            </div>
            <span className="badge badge-warning">{pendingAttendanceApprovals.length} Pending</span>
          </div>

          {pendingAttendanceApprovals.length === 0 ? (
            <div style={{ padding: '1.25rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              All employee check-ins have been reviewed.
            </div>
          ) : (
            <div className="table-wrap" style={{ border: 'none' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Department</th>
                    <th>Date</th>
                    <th>Check In</th>
                    <th>Status</th>
                    <th>Accept / Reject</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingAttendanceApprovals.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.employeeName}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{item.employeeCode}</div>
                      </td>
                      <td>{item.departmentName}</td>
                      <td>{item.workDate}</td>
                      <td>
                        {item.checkInAt
                          ? new Date(item.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                          : '—'}
                      </td>
                      <td><StatusBadge value={item.status} /></td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.45rem' }}>
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            disabled={reviewingId === item.id}
                            onClick={() => handleAttendanceDecision(item.id, item.employeeProfileId, 'approved')}
                          >
                            <Check size={14} /> Accept
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={reviewingId === item.id}
                            onClick={() => handleAttendanceDecision(item.id, item.employeeProfileId, 'rejected')}
                          >
                            <X size={14} /> Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {deptBreakdown.length > 0 && (
        <div className="glass-prism-sunset" style={{ padding: '1.35rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
            Department Attendance Progress
          </h3>
          <div className="grid-2">
            {deptBreakdown.map((dept) => (
              <div
                key={dept.id}
                className="glass-panel"
                style={{
                  padding: '0.95rem 1.15rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '1rem',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>{dept.name}</div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: '0.45rem' }}>
                    {dept.presentToday} / {dept.totalEmployees} Checked In
                  </div>
                  <div className="liquid-progress-track">
                    <div className="liquid-progress-fill" style={{ width: `${dept.rate}%` }} />
                  </div>
                </div>
                <div style={{ fontWeight: 800, fontSize: '1.25rem', color: 'var(--accent-primary)' }}>
                  {dept.rate}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
