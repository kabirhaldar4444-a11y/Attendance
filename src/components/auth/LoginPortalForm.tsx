'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, User, ShieldCheck, ArrowRight, Eye, EyeOff, Sparkles } from 'lucide-react';
import { loginSchema } from '@/lib/validation';
import { useToast } from '@/components/ui/ToastProvider';
import { ThemeToggleButton } from '@/components/ui/ThemeToggleButton';
import type { z } from 'zod';

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPortalForm() {
  const router = useRouter();
  const { toast } = useToast();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    const data = await res.json();
    if (!res.ok) {
      setServerError(data.error || 'Authentication failed.');
      toast({ title: 'Sign in failed', description: data.error, type: 'error' });
      return;
    }

    toast({
      title: `Welcome, ${data.user?.fullName || data.user?.email}`,
      description: `Redirecting to your ${data.user?.role?.toUpperCase()} workspace...`,
      type: 'success',
    });
    router.push(data.redirectTo || '/');
    router.refresh();
  };

  return (
    <div className="liquid-stage liquid-stage-center">
      <div
        className="login-glass-shell"
        style={{
          maxWidth: 1080,
          minHeight: 560,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
        }}
      >
        {/* Left Frosted Brand Panel */}
        <div
          className="glass-prism-aqua"
          style={{
            borderRadius: 0,
            border: 'none',
            borderRight: '1px solid var(--glass-border)',
            padding: '2.5rem 2.25rem',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '1.5rem',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.5rem' }}>
              <div
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 14,
                  background: 'var(--accent-aqua)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 800,
                  color: '#ffffff',
                  fontSize: '1.05rem',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                PA
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: '1.15rem' }}>PulseAttend</div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                  Enterprise Workforce Suite
                </div>
              </div>
            </div>

            <h1 style={{ margin: 0, fontSize: '1.85rem', fontWeight: 800, lineHeight: 1.2 }}>
              One Smart Login. Role-Verified Access.
            </h1>
            <p style={{ margin: '0.85rem 0 0', fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
              Sign in with your Name, Employee ID, or Work Email. Our JWT + Redis RBAC gateway automatically routes you to your authorized Super Admin, Admin, Staff, Employee, or Welcome workspace.
            </p>
          </div>

          <div className="sidebar-promo-pill" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.35rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.9rem' }}>
              <ShieldCheck size={17} /> Zero-Trust Security Active
            </div>
            <div style={{ fontSize: '0.78rem', opacity: 0.94 }}>
              HTTP-Only JWT · Redis Session Revocation · Supabase RLS
            </div>
          </div>
        </div>

        {/* Right Liquid Glass Login Card */}
        <div
          style={{
            padding: '2.5rem 2.25rem',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.5rem' }}>
            <span className="badge badge-info">
              <Sparkles size={12} /> Liquid Glass UI
            </span>
            <ThemeToggleButton />
          </div>

          <h2 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800 }}>Sign In to Workspace</h2>
          <p style={{ margin: '0.35rem 0 1.45rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            Enter your credentials to continue
          </p>

          {serverError && (
            <div
              style={{
                padding: '0.75rem 0.95rem',
                borderRadius: 12,
                background: 'var(--danger-bg)',
                color: 'var(--danger)',
                fontSize: '0.84rem',
                marginBottom: '1rem',
                fontWeight: 600,
              }}
            >
              {serverError}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="form-group">
              <label className="form-label" htmlFor="identifier">
                Email, Full Name, or Employee ID
              </label>
              <div style={{ position: 'relative' }}>
                <User
                  size={16}
                  style={{
                    position: 'absolute',
                    left: 14,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }}
                />
                <input
                  id="identifier"
                  type="text"
                  className="form-input form-input-pill"
                  style={{ paddingLeft: 40 }}
                  placeholder="name@company.com or EMP-1001"
                  {...register('identifier')}
                />
              </div>
              {errors.identifier && <span className="form-error">{errors.identifier.message}</span>}
            </div>

            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" htmlFor="password">
                  Password
                </label>
                <Link href="/forgot-password" style={{ fontSize: '0.78rem', color: 'var(--accent-secondary)', fontWeight: 600 }}>
                  Forgot password?
                </Link>
              </div>
              <div style={{ position: 'relative' }}>
                <Lock
                  size={16}
                  style={{
                    position: 'absolute',
                    left: 14,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                  }}
                />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-input form-input-pill"
                  style={{ paddingLeft: 40, paddingRight: 42 }}
                  placeholder="••••••••"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label="Toggle password visibility"
                  style={{
                    position: 'absolute',
                    right: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {errors.password && <span className="form-error">{errors.password.message}</span>}
            </div>

            <button type="submit" className="btn btn-primary" disabled={isSubmitting} style={{ marginTop: '0.4rem' }}>
              {isSubmitting ? 'Authenticating...' : 'Sign In & Redirect'}
              <ArrowRight size={16} />
            </button>
          </form>

          <div
            style={{
              marginTop: '1.4rem',
              paddingTop: '1rem',
              borderTop: '1px solid var(--glass-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.84rem',
              color: 'var(--text-secondary)',
            }}
          >
            <span>New employee?</span>
            <Link href="/signup" style={{ color: 'var(--accent-secondary)', fontWeight: 700 }}>
              Create Account →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
