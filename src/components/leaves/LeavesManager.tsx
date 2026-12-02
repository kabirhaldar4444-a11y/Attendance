'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Plus, Check, XCircle, Ban, Search, Trash2 } from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, Pagination, Skeleton } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/ToastProvider';
import { useDebounce } from '@/hooks/useDebounce';
import type { AppRole, LeaveApplication, LeaveBalance, LeaveType } from '@/types/database';

export function LeavesManager({ role }: { role: AppRole }) {
  const { toast } = useToast();
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [applications, setApplications] = useState<LeaveApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 400);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [applyOpen, setApplyOpen] = useState(false);
  const [reviewApp, setReviewApp] = useState<LeaveApplication | null>(null);
  const [reviewComments, setReviewComments] = useState('');
  const [deleteApp, setDeleteApp] = useState<LeaveApplication | null>(null);
  const [deletingApp, setDeletingApp] = useState(false);

  const [form, setForm] = useState({
    leaveTypeId: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    reason: '',
    documentUrl: '',
  });

  const isReviewer = role === 'superadmin' || role === 'admin';

  const loadLeaves = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          status: statusFilter,
          page: String(page),
          pageSize: '20',
        });
        if (debouncedSearch.trim()) qs.set('q', debouncedSearch.trim());

        const res = await fetch(`/api/leaves?${qs.toString()}`, {
          cache: 'no-store',
          signal,
        });
        const data = await res.json();
        setLeaveTypes(data.leaveTypes ?? []);
        setBalances(data.balances ?? []);
        setApplications(data.applications ?? []);
        setTotalPages(data.totalPages ?? 1);
        if (data.leaveTypes?.[0]?.id) {
          setForm((prev) => ({ ...prev, leaveTypeId: prev.leaveTypeId || data.leaveTypes[0].id }));
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, debouncedSearch, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadLeaves(controller.signal);
    return () => controller.abort();
  }, [loadLeaves]);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/leaves', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Application failed', description: data.error, type: 'error' });
      return;
    }
    toast({ title: 'Leave Applied', description: 'Submitted for approval.', type: 'success' });
    setApplyOpen(false);
    setForm((prev) => ({ ...prev, reason: '', documentUrl: '' }));
    loadLeaves();
  };

  const handleCancel = async (applicationId: string) => {
    const res = await fetch('/api/leaves', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', applicationId }),
    });
    if (res.ok) {
      toast({ title: 'Application Cancelled', type: 'info' });
      loadLeaves();
    }
  };

  const handleReview = async (decision: 'approved' | 'rejected') => {
    if (!reviewApp) return;
    const res = await fetch('/api/leaves', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        applicationId: reviewApp.id,
        decision,
        comments: reviewComments,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Review blocked', description: data.error, type: 'error' });
      return;
    }
    toast({ title: `Leave ${decision}`, type: decision === 'approved' ? 'success' : 'warning' });
    setReviewApp(null);
    setReviewComments('');
    loadLeaves();
  };

  const handleDeleteLeave = async () => {
    if (!deleteApp) return;
    setDeletingApp(true);
    try {
      const res = await fetch(`/api/leaves?id=${encodeURIComponent(deleteApp.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Delete failed', description: data.error, type: 'error' });
        return;
      }
      toast({ title: 'Leave Record Deleted', type: 'success' });
      setDeleteApp(null);
      loadLeaves();
    } finally {
      setDeletingApp(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>Leave Management</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {isReviewer ? 'Review department & organization leave requests' : 'View leave balances, apply & track applications'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', minWidth: 200 }}>
            <Search size={15} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              className="form-input"
              style={{ paddingLeft: 38 }}
              placeholder="Search leaves..."
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
            />
          </div>
          <select
            className="form-select"
            style={{ width: 'auto' }}
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
          >
            <option value="all">All Status</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="cancelled">Cancelled</option>
          </select>
          {role === 'employee' && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setApplyOpen(true)}>
              <Plus size={15} /> Apply for Leave
            </button>
          )}
        </div>
      </div>

      {role === 'employee' && balances.length > 0 && (
        <div className="grid-stats">
          {balances.map((b) => {
            const avail = Number(b.allocated_days) - Number(b.used_days) - Number(b.pending_days);
            return (
              <div key={b.id} className="glass-card">
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {b.leave_types?.name} ({b.leave_types?.code})
                </div>
                <div style={{ fontSize: '1.6rem', fontWeight: 800, marginTop: 4 }}>{avail} days</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                  Used: {b.used_days} · Pending: {b.pending_days} / {b.allocated_days}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="glass-card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} height={42} />
            ))}
          </div>
        ) : applications.length === 0 ? (
          <EmptyState
            title="No leave applications"
            description="Submitted leave requests and approvals will appear here."
          />
        ) : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Department</th>
                  <th>Leave Type</th>
                  <th>Dates</th>
                  <th>Days</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {applications.map((app) => {
                  const emp = app.employees;
                  const prof = emp && (Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles);
                  return (
                    <tr key={app.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{prof?.full_name || '—'}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{emp?.employee_code}</div>
                      </td>
                      <td>{app.departments?.name || '—'}</td>
                      <td>{app.leave_types?.name}</td>
                      <td>{app.start_date} → {app.end_date}</td>
                      <td>{app.total_days}</td>
                      <td style={{ maxWidth: 220 }}>{app.reason}</td>
                      <td><StatusBadge value={app.status} /></td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.4rem' }}>
                          {app.status === 'pending' && isReviewer && (
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => setReviewApp(app)}>
                              <CalendarOff size={14} /> Review
                            </button>
                          )}
                          {app.status === 'pending' && role === 'employee' && (
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleCancel(app.id)}>
                              <Ban size={14} /> Cancel
                            </button>
                          )}
                          {role === 'superadmin' && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => setDeleteApp(app)}
                              title="Delete Leave Record"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />

      <Modal open={applyOpen} onClose={() => setApplyOpen(false)} title="Apply for Leave">
        <form onSubmit={handleApply} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="form-group">
            <label className="form-label">Leave Type</label>
            <select className="form-select" required value={form.leaveTypeId} onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })}>
              {leaveTypes.map((lt) => (
                <option key={lt.id} value={lt.id}>{lt.name} ({lt.is_paid ? 'Paid' : 'Unpaid'})</option>
              ))}
            </select>
          </div>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Start Date</label>
              <input type="date" className="form-input" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">End Date</label>
              <input type="date" className="form-input" required value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Reason</label>
            <textarea className="form-textarea" rows={3} required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="form-label">Supporting Document URL (Optional)</label>
            <input type="url" className="form-input" placeholder="https://..." value={form.documentUrl} onChange={(e) => setForm({ ...form, documentUrl: e.target.value })} />
          </div>
          <button type="submit" className="btn btn-primary">Submit Leave Application</button>
        </form>
      </Modal>

      <Modal open={Boolean(reviewApp)} onClose={() => setReviewApp(null)} title="Review Leave Application">
        {reviewApp && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="glass-panel" style={{ padding: '0.9rem', fontSize: '0.88rem' }}>
              <div><strong>Type:</strong> {reviewApp.leave_types?.name}</div>
              <div><strong>Dates:</strong> {reviewApp.start_date} to {reviewApp.end_date} ({reviewApp.total_days} days)</div>
              <div><strong>Reason:</strong> {reviewApp.reason}</div>
            </div>
            <div className="form-group">
              <label className="form-label">Review Comments</label>
              <textarea className="form-textarea" rows={2} value={reviewComments} onChange={(e) => setReviewComments(e.target.value)} placeholder="Optional approval/rejection note" />
            </div>
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-danger" onClick={() => handleReview('rejected')}>
                <XCircle size={15} /> Reject
              </button>
              <button type="button" className="btn btn-success" onClick={() => handleReview('approved')}>
                <Check size={15} /> Approve
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteApp)}
        onClose={() => setDeleteApp(null)}
        onConfirm={handleDeleteLeave}
        loading={deletingApp}
        danger
        title="Delete Leave Application?"
        message="This removes the leave application and records it in audit logs."
        confirmLabel="Yes, Delete"
      />
    </div>
  );
}
