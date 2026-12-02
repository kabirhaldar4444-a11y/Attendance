'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, User, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { loginSchema } from '@/lib/validation';
import { useToast } from '@/components/ui/ToastProvider';
import { Auth3DStage } from '@/components/auth/Auth3DStage';
import type { CharacterMood } from '@/components/auth/Interactive3DCharacter';
import type { z } from 'zod';

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPortalForm() {
  const router = useRouter();
  const { toast } = useToast();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [focusedField, setFocusedField] = useState<'identifier' | 'password' | null>(null);
  const [authOutcome, setAuthOutcome] = useState<'success' | 'error' | null>(null);

  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '' },
  });

  const identifierValue = watch('identifier') || '';
  const lookProgress = Math.min(1, identifierValue.length / 24);

  const actionState: CharacterMood = useMemo(() => {
    if (isSubmitting) return 'loading';
    if (authOutcome === 'success') return 'success';
    if (authOutcome === 'error') return 'error';
    if (focusedField === 'password') return 'typing_password';
    if (focusedField === 'identifier') return 'typing_email';
    return 'idle';
  }, [isSubmitting, authOutcome, focusedField]);

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    setAuthOutcome(null);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const data = await res.json();

      if (!res.ok) {
        setAuthOutcome('error');
        setServerError(data.error || 'Authentication failed.');
        toast({ title: 'Sign in failed', description: data.error, type: 'error' });
        return;
      }

      setAuthOutcome('success');
      toast({
        title: `Welcome, ${data.user?.fullName || data.user?.email}`,
        description: `Redirecting to ${data.user?.role?.toUpperCase()}...`,
        type: 'success',
      });

      await new Promise((resolve) => setTimeout(resolve, 550));
      router.push(data.redirectTo || '/');
      router.refresh();
    } catch {
      setAuthOutcome('error');
      setServerError('Network error. Please try again.');
    }
  };

  const identifierReg = register('identifier');
  const passwordReg = register('password');

  return (
    <Auth3DStage
      title="Sign In"
      actionState={actionState}
      lookProgress={lookProgress}
      showPassword={showPassword}
    >
      {serverError && (
        <div
          style={{
            padding: '0.7rem 0.9rem',
            borderRadius: 12,
            background: 'var(--danger-bg)',
            color: 'var(--danger)',
            fontSize: '0.83rem',
            marginBottom: '1rem',
            fontWeight: 600,
          }}
        >
          {serverError}
        </div>
      )}

      <form
        onSubmit={handleSubmit(onSubmit, () => setAuthOutcome('error'))}
        style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}
      >
        <div className="form-group">
          <div style={{ position: 'relative' }}>
            <User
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
              id="identifier"
              type="text"
              aria-label="Email or Employee ID"
              className="form-input form-input-pill"
              style={{ paddingLeft: 40 }}
              placeholder="Email or Employee ID"
              {...identifierReg}
              onFocus={() => setFocusedField('identifier')}
              onBlur={(e) => {
                identifierReg.onBlur(e);
                setFocusedField((prev) => (prev === 'identifier' ? null : prev));
              }}
              onChange={(e) => {
                if (authOutcome) setAuthOutcome(null);
                if (serverError) setServerError(null);
                identifierReg.onChange(e);
              }}
            />
          </div>
          {errors.identifier && <span className="form-error">{errors.identifier.message}</span>}
        </div>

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
              aria-label="Password"
              className="form-input form-input-pill"
              style={{ paddingLeft: 40, paddingRight: 42 }}
              placeholder="Password"
              {...passwordReg}
              onFocus={() => setFocusedField('password')}
              onBlur={(e) => {
                passwordReg.onBlur(e);
                setFocusedField((prev) => (prev === 'password' ? null : prev));
              }}
              onChange={(e) => {
                if (authOutcome) setAuthOutcome(null);
                if (serverError) setServerError(null);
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

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '-0.25rem' }}>
          <Link
            href="/forgot-password"
            style={{ fontSize: '0.78rem', color: 'var(--accent-secondary)', fontWeight: 600 }}
          >
            Forgot password?
          </Link>
        </div>

        <button
          type="submit"
          className="btn btn-primary"
          disabled={isSubmitting || authOutcome === 'success'}
        >
          {isSubmitting ? 'Signing In...' : authOutcome === 'success' ? 'Signed In' : 'Sign In'}
          <ArrowRight size={16} />
        </button>
      </form>

      <div
        style={{
          marginTop: '1.25rem',
          paddingTop: '0.9rem',
          borderTop: '1px solid var(--glass-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '0.82rem',
          color: 'var(--text-secondary)',
        }}
      >
        <span>New here?</span>
        <Link href="/signup" style={{ color: 'var(--accent-secondary)', fontWeight: 700 }}>
          Create Account →
        </Link>
      </div>
    </Auth3DStage>
  );
}
