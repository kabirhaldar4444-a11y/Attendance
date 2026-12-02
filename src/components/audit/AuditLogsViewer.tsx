'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, Search } from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, Pagination, Skeleton } from '@/components/ui/EmptyState';
import { useDebounce } from '@/hooks/useDebounce';
import type { AuditLog } from '@/types/database';

export function AuditLogsViewer() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [actionFilter, setActionFilter] = useState('');
  const debouncedAction = useDebounce(actionFilter, 400);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ page: String(page) });
        if (debouncedAction.trim()) qs.set('action', debouncedAction.trim());
        const res = await fetch(`/api/audit-logs?${qs.toString()}`, {
          cache: 'no-store',
          signal,
        });
        const data = await res.json();
        setLogs(data.logs ?? []);
        setTotalPages(data.totalPages ?? 1);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      } finally {
        setLoading(false);
      }
    },
    [page, debouncedAction]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadLogs(controller.signal);
    return () => controller.abort();
  }, [loadLogs]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>Immutable Audit Logs</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Tamper-proof trail of logins, bulk attendance, edits, leave reviews, and settings changes
          </p>
        </div>
        <span className="badge badge-purple">
          <ShieldAlert size={12} /> Super Admin Only · Append-Only DB Trigger
        </span>
      </div>

      <div className="glass-card" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: 1, maxWidth: 400 }}>
          <Search size={15} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            className="form-input"
            style={{ paddingLeft: 38 }}
            placeholder="Filter by action (e.g. attendance, leave, auth)..."
            value={actionFilter}
            onChange={(e) => {
              setPage(1);
              setActionFilter(e.target.value);
            }}
          />
        </div>
      </div>

      <div className="glass-card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} height={40} />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <EmptyState title="No audit events found" description="System actions will automatically be recorded here." />
        ) : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td style={{ whiteSpace: 'nowrap', fontSize: '0.8rem' }}>
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td>{log.actor_email || 'System'}</td>
                    <td>{log.actor_role ? <StatusBadge value={log.actor_role} /> : '—'}</td>
                    <td><code>{log.action}</code></td>
                    <td>{log.entity_type}</td>
                    <td style={{ maxWidth: 280, fontSize: '0.76rem', color: 'var(--text-secondary)', wordBreak: 'break-word' }}>
                      {log.new_data ? JSON.stringify(log.new_data).slice(0, 140) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
    </div>
  );
}
