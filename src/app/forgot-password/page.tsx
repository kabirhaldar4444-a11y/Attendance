'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, CheckCircle2 } from 'lucide-react';
import { forgotPasswordSchema } from '@/lib/validation';
import { ThemeToggleButton } from '@/components/ui/ThemeToggleButton';
import type { z } from 'zod';

type ForgotValues = z.infer<typeof forgotPasswordSchema>;

export default function ForgotPasswordPage() {
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotValues>({ resolver: zodResolver(forgotPasswordSchema) });

  const onSubmit = async (values: ForgotValues) => {
    setErr(null);
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || 'Failed to send reset link.');
      return;
    }
    setSentMessage(data.message);
  };

  return (
    <div className="liquid-stage liquid-stage-center">
      <div className="glass-card" style={{ width: '100%', maxWidth: 420, padding: '2rem', position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Link href="/login" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
            ← Back to Sign In
          </Link>
          <ThemeToggleButton compact />
        </div>
        <h1 style={{ margin: '0.8rem 0 0.35rem', fontSize: '1.4rem', fontWeight: 800 }}>Reset Password</h1>
        <p style={{ margin: '0 0 1.25rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          Enter your registered email to receive a secure password recovery link.
        </p>

        {sentMessage ? (
          <div style={{ padding: '1rem', borderRadius: 12, background: 'var(--success-bg)', color: 'var(--success)', display: 'flex', gap: '0.6rem', alignItems: 'flex-start' }}>
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>{sentMessage}</span>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {err && <div className="form-error">{err}</div>}
            <div className="form-group">
              <label className="form-label" htmlFor="email">Email</label>
              <div style={{ position: 'relative' }}>
                <Mail size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input id="email" type="email" className="form-input" style={{ paddingLeft: 38 }} placeholder="you@company.com" {...register('email')} />
              </div>
              {errors.email && <span className="form-error">{errors.email.message}</span>}
            </div>
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? 'Sending Link...' : 'Send Recovery Link'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

