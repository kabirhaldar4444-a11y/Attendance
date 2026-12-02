'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, Lock, User, Phone, CheckCircle2, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { signupSchema } from '@/lib/validation';
import { useToast } from '@/components/ui/ToastProvider';
import { Auth3DStage } from '@/components/auth/Auth3DStage';
import type { CharacterMood } from '@/components/auth/Interactive3DCharacter';
import type { z } from 'zod';

type SignupValues = z.infer<typeof signupSchema>;

export default function SignupPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<'field' | 'password' | null>(null);
  const [authOutcome, setAuthOutcome] = useState<'success' | 'error' | null>(null);

  const {
    register,
    watch,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { fullName: '', email: '', phone: '', password: '' },
  });

  const emailValue = watch('email') || watch('fullName') || '';
  const lookProgress = Math.min(1, emailValue.length / 24);

  const actionState: CharacterMood = useMemo(() => {
    if (isSubmitting) return 'loading';
    if (authOutcome === 'success' || confirmMessage) return 'success';
    if (authOutcome === 'error') return 'error';
    if (focusedField === 'password') return 'typing_password';
    if (focusedField === 'field') return 'typing_email';
    return 'idle';
  }, [isSubmitting, authOutcome, confirmMessage, focusedField]);

  const onSubmit = async (values: SignupValues) => {
    setServerError(null);
    setAuthOutcome(null);

    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthOutcome('error');
        setServerError(data.error || 'Could not create account.');
        toast({ title: 'Signup failed', description: data.error, type: 'error' });
        return;
      }

      setAuthOutcome('success');
      if (data.requiresEmailConfirm) {
        setConfirmMessage(data.message);
        toast({ title: 'Account created', description: 'Verify your email to continue.', type: 'success' });
        return;
      }

      toast({ title: 'Welcome to PulseAttend', description: 'Redirecting to onboarding...', type: 'success' });
      await new Promise((resolve) => setTimeout(resolve, 550));
      router.push(data.redirectTo || '/welcome');
      router.refresh();
    } catch {
      setAuthOutcome('error');
      setServerError('Network error. Please try again.');
    }
  };

  const fullNameReg = register('fullName');
  const emailReg = register('email');
  const phoneReg = register('phone');
  const passwordReg = register('password');

  return (
    <Auth3DStage
      title="Create Account"
      actionState={actionState}
      lookProgress={lookProgress}
      showPassword={showPassword}
    >
      {confirmMessage ? (
        <div
          style={{
            padding: '1.15rem',
            borderRadius: 14,
            background: 'var(--success-bg)',
            border: '1px solid rgba(16,185,129,0.35)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 700, color: 'var(--success)' }}>
            <CheckCircle2 size={18} /> Registration Complete
          </div>
          <p style={{ fontSize: '0.86rem', margin: '0.55rem 0 1rem', color: 'var(--text-primary)' }}>
            {confirmMessage}
          </p>
          <Link href="/login" className="btn btn-primary btn-sm">
            Go to Sign In
          </Link>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit(onSubmit, () => setAuthOutcome('error'))}
          style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}
        >
          {serverError && (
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
              {serverError}
            </div>
          )}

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
                id="fullName"
                aria-label="Full Name"
                className="form-input form-input-pill"
                style={{ paddingLeft: 40 }}
                placeholder="Full Name"
                {...fullNameReg}
                onFocus={() => setFocusedField('field')}
                onBlur={(e) => {
                  fullNameReg.onBlur(e);
                  setFocusedField((prev) => (prev === 'field' ? null : prev));
                }}
                onChange={(e) => {
                  if (authOutcome) setAuthOutcome(null);
                  if (serverError) setServerError(null);
                  fullNameReg.onChange(e);
                }}
              />
            </div>
            {errors.fullName && <span className="form-error">{errors.fullName.message}</span>}
          </div>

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
                placeholder="Work Email"
                {...emailReg}
                onFocus={() => setFocusedField('field')}
                onBlur={(e) => {
                  emailReg.onBlur(e);
                  setFocusedField((prev) => (prev === 'field' ? null : prev));
                }}
                onChange={(e) => {
                  if (authOutcome) setAuthOutcome(null);
                  if (serverError) setServerError(null);
                  emailReg.onChange(e);
                }}
              />
            </div>
            {errors.email && <span className="form-error">{errors.email.message}</span>}
          </div>

          <div className="form-group">
            <div style={{ position: 'relative' }}>
              <Phone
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
                id="phone"
                aria-label="Phone Number"
                className="form-input form-input-pill"
                style={{ paddingLeft: 40 }}
                placeholder="Phone (Optional)"
                {...phoneReg}
                onFocus={() => setFocusedField('field')}
                onBlur={(e) => {
                  phoneReg.onBlur(e);
                  setFocusedField((prev) => (prev === 'field' ? null : prev));
                }}
              />
            </div>
            {errors.phone && <span className="form-error">{errors.phone.message}</span>}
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
                placeholder="Password (8+ chars, 1 upper, 1 number)"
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

          <button
            type="submit"
            className="btn btn-primary"
            disabled={isSubmitting || authOutcome === 'success'}
          >
            {isSubmitting ? 'Creating Account...' : 'Sign Up'}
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
            <span>Already have an account?</span>
            <Link href="/login" style={{ color: 'var(--accent-secondary)', fontWeight: 700 }}>
              Sign In →
            </Link>
          </div>
        </form>
      )}
    </Auth3DStage>
  );
}
