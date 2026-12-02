import React from 'react';

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'info',
  hoverTitle,
  hoverContent,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: React.ReactNode;
  tone?: 'info' | 'success' | 'warning' | 'danger' | 'purple';
  hoverTitle?: string;
  hoverContent?: React.ReactNode;
}) {
  const toneColors: Record<string, { bg: string; fg: string }> = {
    info: { bg: 'var(--info-bg)', fg: 'var(--info)' },
    success: { bg: 'var(--success-bg)', fg: 'var(--success)' },
    warning: { bg: 'var(--warning-bg)', fg: 'var(--warning)' },
    danger: { bg: 'var(--danger-bg)', fg: 'var(--danger)' },
    purple: { bg: 'var(--purple-bg)', fg: 'var(--purple)' },
  };

  const c = toneColors[tone] ?? toneColors.info;

  return (
    <div className="card-3d-wrap" tabIndex={hoverContent ? 0 : undefined}>
      <div
        className="glass-card card-3d"
        style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem', cursor: hoverContent ? 'pointer' : 'default' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
            {label}
          </span>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 12,
              background: c.bg,
              color: c.fg,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.6)',
            }}
          >
            {icon}
          </div>
        </div>
        <div style={{ fontSize: '1.85rem', fontWeight: 800, letterSpacing: '-0.03em' }}>
          {value}
        </div>
        {hint && (
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            {hint}
          </div>
        )}
      </div>

      {hoverContent && (
        <div className="card-3d-popover">
          {hoverTitle && (
            <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: c.fg, marginBottom: '0.45rem' }}>
              {hoverTitle}
            </div>
          )}
          {hoverContent}
        </div>
      )}
    </div>
  );
}
