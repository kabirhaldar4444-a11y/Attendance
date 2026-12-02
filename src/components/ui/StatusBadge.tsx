import React from 'react';

const VARIANT_MAP: Record<string, string> = {
  present: 'badge-success',
  approved: 'badge-success',
  accepted: 'badge-success',
  active: 'badge-success',
  late: 'badge-warning',
  half_day: 'badge-warning',
  pending: 'badge-warning',
  pending_assignment: 'badge-warning',
  absent: 'badge-danger',
  rejected: 'badge-danger',
  suspended: 'badge-danger',
  inactive: 'badge-danger',
  terminated: 'badge-danger',
  on_leave: 'badge-info',
  holiday: 'badge-purple',
  weekend: 'badge-neutral',
  cancelled: 'badge-neutral',
  superadmin: 'badge-purple',
  admin: 'badge-info',
  staff: 'badge-warning',
  employee: 'badge-success',
};

export function StatusBadge({ value }: { value: string }) {
  const normalized = value.toLowerCase();
  const cls = VARIANT_MAP[normalized] ?? 'badge-neutral';
  return <span className={`badge ${cls}`}>{value.replace(/_/g, ' ')}</span>;
}

