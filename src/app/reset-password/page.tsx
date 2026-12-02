'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { resetPasswordSchema } from '@/lib/validation';
import { useToast } from '@/components/ui/ToastProvider';
import { Auth3DStage } from '@/components/auth/Auth3DStage';
import type { CharacterMood } from '@/components/auth/Interactive3DCharacter';
import type { z } from 'zod';

type ResetValues = z.infer<typeof resetPasswordSchema>;

export default function ResetPasswordPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [err, setErr] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState(false);
  const [outcome, setOutcome] = useState<'success' | 'error' | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '' },
  });

  const actionState: CharacterMood = useMemo(() => {
    if (isSubmitting) return 'loading';
    if (outcome === 'success') return 'success';
    if (outcome === 'error') return 'error';
    if (focused) return 'typing_password';
    return 'idle';
  }, [isSubmitting, outcome, focused]);

  const onSubmit = async (values: ResetValues) => {
    setErr(null);
    setOutcome(null);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const data = await res.json();
      if (!res.ok) {
        setOutcome('error');
        setErr(data.error || 'Could not update password.');
        return;
      }
      setOutcome('success');
      toast({ title: 'Password Updated', description: data.message, type: 'success' });
      await new Promise((resolve) => setTimeout(resolve, 550));
      router.push('/login');
    } catch {
      setOutcome('error');
      setErr('Network error. Please try again.');
    }
  };

  const passwordReg = register('password');

  return (
    <Auth3DStage
      title="Set New Password"
      subtitle="Enter a new password for your account."
      actionState={actionState}
      showPassword={showPassword}
    >
      <form
        onSubmit={handleSubmit(onSubmit, () => setOutcome('error'))}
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
            <Lock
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
              id="password"
              type={showPassword ? 'text' : 'password'}
              aria-label="New Password"
              className="form-input form-input-pill"
              style={{ paddingLeft: 40, paddingRight: 42 }}
              placeholder="Min 8 chars, 1 uppercase, 1 number"
              {...passwordReg}
              onFocus={() => setFocused(true)}
              onBlur={(e) => {
                passwordReg.onBlur(e);
                setFocused(false);
              }}
              onChange={(e) => {
                if (outcome) setOutcome(null);
                if (err) setErr(null);
                passwordReg.onChange(e);
              }}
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
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {errors.password && <span className="form-error">{errors.password.message}</span>}
        </div>

        <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Updating...' : 'Save New Password'}
          <ArrowRight size={16} />
        </button>

        <div
          style={{
            marginTop: '0.5rem',
            paddingTop: '0.85rem',
            borderTop: '1px solid var(--glass-border)',
            textAlign: 'center',
            fontSize: '0.82rem',
          }}
        >
          <Link href="/login" style={{ color: 'var(--accent-secondary)', fontWeight: 700 }}>
            ← Return to Sign In
          </Link>
        </div>
      </form>
    </Auth3DStage>
  );
}
