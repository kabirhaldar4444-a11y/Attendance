'use client';

import React from 'react';
import { ThemeToggleButton } from '@/components/ui/ThemeToggleButton';
import { ThreeDCard } from '@/components/ui/ThreeDCard';
import {
  Interactive3DCharacter,
  type CharacterMood,
} from '@/components/auth/Interactive3DCharacter';

interface Auth3DStageProps {
  title: string;
  subtitle?: string;
  actionState: CharacterMood;
  lookProgress?: number;
  showPassword?: boolean;
  children: React.ReactNode;
}

export function Auth3DStage({
  title,
  subtitle,
  actionState,
  lookProgress = 0,
  showPassword = false,
  children,
}: Auth3DStageProps) {
  return (
    <div className="liquid-stage liquid-stage-center">
      <div className="login-3d-stage">
        <Interactive3DCharacter
          mood={actionState}
          lookProgress={lookProgress}
          showPassword={showPassword}
        />

        <ThreeDCard maxRotation={5} glowOpacity={0.18}>
          <div style={{ padding: '2rem 1.85rem' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '1.2rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 11,
                    background: 'var(--accent-aqua)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    color: '#ffffff',
                    fontSize: '0.88rem',
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  PA
                </div>
                <span style={{ fontWeight: 800, fontSize: '1.05rem', letterSpacing: '-0.02em' }}>
                  PulseAttend
                </span>
              </div>
              <ThemeToggleButton compact />
            </div>

            <h1 style={{ margin: 0, fontSize: '1.48rem', fontWeight: 800 }}>{title}</h1>
            {subtitle && (
              <p
                style={{
                  margin: '0.35rem 0 0',
                  fontSize: '0.84rem',
                  color: 'var(--text-secondary)',
                }}
              >
                {subtitle}
              </p>
            )}

            <div style={{ marginTop: '1.25rem' }}>{children}</div>
          </div>
        </ThreeDCard>
      </div>
    </div>
  );
}
