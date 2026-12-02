import React from 'react';
import { Skeleton } from './EmptyState';

export function PageSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', flex: 1, maxWidth: 340 }}>
          <Skeleton height={28} width="70%" />
          <Skeleton height={16} width="100%" />
        </div>
        <Skeleton height={40} width={140} />
      </div>

      <div className="grid-stats">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} height={116} />
        ))}
      </div>

      <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} height={42} />
        ))}
      </div>
    </div>
  );
}

