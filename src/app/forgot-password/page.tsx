'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, CheckCircle2, ArrowRight } from 'lucide-react';
import { forgotPasswordSchema } from '@/lib/validation';
import { Auth3DStage } from '@/components/auth/Auth3DStage';
import type { CharacterMood } from '@/components/auth/Interactive3DCharacter';
import type { z } from 'zod';

type ForgotValues = z.infer<typeof forgotPasswordSchema>;

export default function ForgotPasswordPage() {
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);

  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const emailVal = watch('email') || '';
  const lookProgress = Math.min(1, emailVal.length / 24);

  const actionState: CharacterMood = useMemo(() => {
    if (isSubmitting) return 'loading';
    if (sentMessage) return 'success';
    if (err || errors.email) return 'error';
    if (focused) return 'typing_email';
    return 'idle';
  }, [isSubmitting, sentMessage, err, errors.email, focused]);

  const onSubmit = async (values: ForgotValues) => {
    setErr(null);
    try {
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
    } catch {
      setErr('Network error. Please try again.');
    }
  };

  const emailReg = register('email');

  return (
    <Auth3DStage
      title="Forgot Password"
      subtitle="Enter your email to receive a password reset link."
      actionState={actionState}
      lookProgress={lookProgress}
    >
      {sentMessage ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div
            style={{
              padding: '1rem',
              borderRadius: 12,
              background: 'var(--success-bg)',
              color: 'var(--success)',
              display: 'flex',
              gap: '0.6rem',
              alignItems: 'flex-start',
            }}
          >
            <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span style={{ fontSize: '0.86rem', color: 'var(--text-primary)' }}>
              {sentMessage}
            </span>
          </div>
          <Link href="/login" className="btn btn-primary">
            Back to Sign In
          </Link>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit(onSubmit)}
          style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
        >
          {err && (
            <div
              style={{
                padding: '0.7rem 0.9rem',
                borderRadius: 12,
                background: 'var(--danger-bg)',
                color: 'var(--danger)',
                fontSize: '0.83rem',
                fontWeight: 600,
              }}
            >
              {err}
            </div>
          )}

          <div className="form-group">
            <div style={{ position: 'relative' }}>
              <Mail
                size={16}
                style={{
                  position: 'absolute',
                  left: 14,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                id="email"
                type="email"
                aria-label="Email Address"
                className="form-input form-input-pill"
                style={{ paddingLeft: 40 }}
                placeholder="you@company.com"
                {...emailReg}
                onFocus={() => setFocused(true)}
                onBlur={(e) => {
                  emailReg.onBlur(e);
                  setFocused(false);
                }}
                onChange={(e) => {
                  if (err) setErr(null);
                  emailReg.onChange(e);
                }}
              />
            </div>
            {errors.email && <span className="form-error">{errors.email.message}</span>}
          </div>

          <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
            {isSubmitting ? 'Sending Link...' : 'Send Recovery Link'}
            <ArrowRight size={16} />
          </button>

          <div
            style={{
              marginTop: '0.5rem',
              paddingTop: '0.85rem',
              borderTop: '1px solid var(--glass-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.82rem',
              color: 'var(--text-secondary)',
            }}
          >
            <Link href="/login" style={{ color: 'var(--accent-secondary)', fontWeight: 700 }}>
              ← Back to Sign In
            </Link>
            <Link href="/signup" style={{ color: 'var(--accent-secondary)', fontWeight: 700 }}>
              Create Account →
            </Link>
          </div>
        </form>
      )}
    </Auth3DStage>
  );
}
