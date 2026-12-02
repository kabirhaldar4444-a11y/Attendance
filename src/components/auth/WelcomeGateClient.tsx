'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, ShieldAlert, RefreshCw, LogOut, CheckCircle2, Building2 } from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useToast } from '@/components/ui/ToastProvider';
import { ThemeToggleButton } from '@/components/ui/ThemeToggleButton';
import type { AuthSessionUser } from '@/types/database';

export function WelcomeGateClient({ user }: { user: AuthSessionUser }) {
  const router = useRouter();
  const { toast } = useToast();
  const [checking, setChecking] = useState(false);

  const handleCheckApproval = async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.destination && data.destination !== '/welcome') {
        toast({
          title: 'Department Assigned!',
          description: 'Your workspace is now active. Redirecting...',
          type: 'success',
        });
        router.push(data.destination);
        router.refresh();
        return;
      }
      toast({
        title: 'Still Pending Assignment',
        description: 'An Admin or Super Admin has not assigned your department yet.',
        type: 'info',
      });
    } finally {
      setChecking(false);
    }
  };

  const handleSignOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  };

  return (
    <div className="liquid-stage liquid-stage-center">
      <div className="glass-card" style={{ width: '100%', maxWidth: 620, padding: '2.25rem', position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <span className="badge badge-warning">
            <Clock size={12} /> Welcome & Pending Assignment
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <StatusBadge value={user.onboardingStatus} />
            <ThemeToggleButton compact />
          </div>
        </div>

        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
          Welcome to PulseAttend, {user.fullName || user.email}!
        </h1>
        <p style={{ margin: '0.6rem 0 1.5rem', fontSize: '0.94rem', color: 'var(--text-secondary)' }}>
          Your account has been verified and secured. For organization security, attendance check-in,
          leave requests, and team directories remain locked until an <strong>Admin</strong> or{' '}
          <strong>Super Admin</strong> assigns your department, shift, and reporting manager.
        </p>

        <div className="glass-panel" style={{ padding: '1.15rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Account Email</div>
            <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{user.email}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Assigned Role</div>
            <div style={{ fontWeight: 600, fontSize: '0.9rem', textTransform: 'capitalize' }}>{user.role}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Department</div>
            <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--warning)' }}>
              {user.departmentName || 'Awaiting Assignment'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '1.6rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <CheckCircle2 size={16} color="var(--success)" />
            <span>Step 1: Account registered & secured with JWT + Redis session</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Building2 size={16} color="var(--warning)" />
            <span>Step 2: Admin / Super Admin assigns Department, Shift & Manager</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <ShieldAlert size={16} color="var(--text-muted)" />
            <span>Step 3: Attendance Check-In & Leave Portal unlocks automatically</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'space-between' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleCheckApproval}
            disabled={checking}
          >
            <RefreshCw size={16} />
            {checking ? 'Checking Approval Status...' : 'Check Assignment Status'}
          </button>

          <button type="button" className="btn btn-secondary" onClick={handleSignOut}>
            <LogOut size={16} />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}

