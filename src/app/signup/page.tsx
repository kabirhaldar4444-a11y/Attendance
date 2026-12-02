'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, Lock, User, Phone, CheckCircle2 } from 'lucide-react';
import { signupSchema } from '@/lib/validation';
import { useToast } from '@/components/ui/ToastProvider';
import { ThemeToggleButton } from '@/components/ui/ThemeToggleButton';
import type { z } from 'zod';

type SignupValues = z.infer<typeof signupSchema>;

export default function SignupPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
  });

  const onSubmit = async (values: SignupValues) => {
    setServerError(null);
    const res = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    });
    const data = await res.json();
    if (!res.ok) {
      setServerError(data.error || 'Could not create account.');
      toast({ title: 'Signup failed', description: data.error, type: 'error' });
      return;
    }

    if (data.requiresEmailConfirm) {
      setConfirmMessage(data.message);
      toast({ title: 'Account created', description: 'Verify your email to continue.', type: 'success' });
      return;
    }

    toast({ title: 'Welcome to PulseAttend', description: 'Your account is awaiting department assignment.', type: 'success' });
    router.push(data.redirectTo || '/welcome');
    router.refresh();
  };

  return (
    <div className="liquid-stage liquid-stage-center">
      <div className="glass-card" style={{ width: '100%', maxWidth: 460, padding: '2rem', position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', gap: '0.5rem' }}>
          <Link href="/login" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
            ← Back to Sign In
          </Link>
          <ThemeToggleButton compact />
        </div>

        <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 800 }}>Create Your Account</h1>
        <p style={{ margin: '0.4rem 0 1.35rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          After signup, you will see the Welcome portal until an Admin or Super Admin assigns your department & shift.
        </p>

        {confirmMessage ? (
          <div style={{ padding: '1.25rem', borderRadius: 12, background: 'var(--success-bg)', border: '1px solid rgba(16,185,129,0.35)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, color: 'var(--success)' }}>
              <CheckCircle2 size={18} /> Registration Complete
            </div>
            <p style={{ fontSize: '0.88rem', margin: '0.5rem 0 1rem' }}>{confirmMessage}</p>
            <Link href="/login" className="btn btn-primary btn-sm">
              Go to Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
            {serverError && (
              <div style={{ padding: '0.7rem', borderRadius: 10, background: 'var(--danger-bg)', color: 'var(--danger)', fontSize: '0.84rem' }}>
                {serverError}
              </div>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor="fullName">Full Name</label>
              <div style={{ position: 'relative' }}>
                <User size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input id="fullName" className="form-input" style={{ paddingLeft: 38 }} placeholder="Jane Doe" {...register('fullName')} />
              </div>
              {errors.fullName && <span className="form-error">{errors.fullName.message}</span>}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="email">Email Address</label>
              <div style={{ position: 'relative' }}>
                <Mail size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input id="email" type="email" className="form-input" style={{ paddingLeft: 38 }} placeholder="jane@company.com" {...register('email')} />
              </div>
              {errors.email && <span className="form-error">{errors.email.message}</span>}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="phone">Phone Number (Optional)</label>
              <div style={{ position: 'relative' }}>
                <Phone size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input id="phone" className="form-input" style={{ paddingLeft: 38 }} placeholder="+91 98765 43210" {...register('phone')} />
              </div>
              {errors.phone && <span className="form-error">{errors.phone.message}</span>}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="password">Password</label>
              <div style={{ position: 'relative' }}>
                <Lock size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                <input id="password" type="password" className="form-input" style={{ paddingLeft: 38 }} placeholder="Min 8 chars, 1 uppercase, 1 number" {...register('password')} />
              </div>
              {errors.password && <span className="form-error">{errors.password.message}</span>}
            </div>

            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? 'Creating Secure Account...' : 'Sign Up'}
            </button>

            <div style={{ textAlign: 'center', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              Already registered?{' '}
              <Link href="/login" style={{ color: 'var(--accent-secondary)', fontWeight: 700 }}>
                Sign in
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

