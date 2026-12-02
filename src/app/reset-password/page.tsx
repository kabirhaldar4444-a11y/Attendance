'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Lock } from 'lucide-react';
import { resetPasswordSchema } from '@/lib/validation';
import { useToast } from '@/components/ui/ToastProvider';
import { ThemeToggleButton } from '@/components/ui/ThemeToggleButton';
import type { z } from 'zod';

type ResetValues = z.infer<typeof resetPasswordSchema>;

export default function ResetPasswordPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [err, setErr] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({ resolver: zodResolver(resetPasswordSchema) });

  const onSubmit = async (values: ResetValues) => {
    setErr(null);
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || 'Could not update password.');
      return;
    }
    toast({ title: 'Password Updated', description: data.message, type: 'success' });
    router.push('/login');
  };

  return (
    <div className="liquid-stage liquid-stage-center">
      <div className="glass-card" style={{ width: '100%', maxWidth: 420, padding: '2rem', position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
          <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>Set New Password</h1>
          <ThemeToggleButton compact />
        </div>
        <p style={{ margin: '0 0 1.25rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          Updating your password invalidates all prior JWT sessions across devices.
        </p>

        <form onSubmit={handleSubmit(onSubmit)} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {err && <div className="form-error">{err}</div>}
          <div className="form-group">
            <label className="form-label" htmlFor="password">New Password</label>
            <div style={{ position: 'relative' }}>
              <Lock size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input id="password" type="password" className="form-input" style={{ paddingLeft: 38 }} placeholder="Min 8 chars, 1 uppercase, 1 number" {...register('password')} />
            </div>
            {errors.password && <span className="form-error">{errors.password.message}</span>}
          </div>
          <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
            {isSubmitting ? 'Updating...' : 'Save New Password'}
          </button>
          <Link href="/login" style={{ textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            Return to Sign In
          </Link>
        </form>
      </div>
    </div>
  );
}

