'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  LogIn,
  LogOut,
  Clock,
  CalendarOff,
  Award,
  Edit3,
  Coffee,
  Play,
  Square,
  CalendarHeart,
  Droplets,
  CheckCircle2,
  FileText,
  Save,
} from 'lucide-react';
import { StatCard } from '@/components/dashboard/StatCard';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Skeleton, EmptyState } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/ToastProvider';
import { TaskAssignedHoverCell } from '@/components/attendance/TaskAssignedHoverCell';
import { getTaskAssignedText } from '@/lib/attendance-export';
import type { AttendanceBreak, AttendanceRecord, LeaveApplication, LeaveBalance } from '@/types/database';

export function EmployeeDashboardView() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [todayAtt, setTodayAtt] = useState<AttendanceRecord | null>(null);
  const [todayBreaks, setTodayBreaks] = useState<AttendanceBreak[]>([]);
  const [maxBreakMinutes, setMaxBreakMinutes] = useState(60);
  const [todayHoliday, setTodayHoliday] = useState<{ isHoliday: boolean; isSunday: boolean; name: string | null }>({
    isHoliday: false,
    isSunday: false,
    name: null,
  });
  const [holidayConfirmOpen, setHolidayConfirmOpen] = useState(false);
  const [checkoutConfirmOpen, setCheckoutConfirmOpen] = useState(false);
  const [shortBreakModalOpen, setShortBreakModalOpen] = useState(false);
  const [shortBreakReason, setShortBreakReason] = useState('Restroom / Loo');
  const [taskAssigned, setTaskAssigned] = useState('');
  const [savingTask, setSavingTask] = useState(false);

  const [recentAtt, setRecentAtt] = useState<AttendanceRecord[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [pendingLeaves, setPendingLeaves] = useState<LeaveApplication[]>([]);
  const [monthlyPct, setMonthlyPct] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/dashboard', { cache: 'no-store' });
      const data = await res.json();
      const todayRec: AttendanceRecord | null = data.todayAttendance ?? null;
      setTodayAtt(todayRec);
      if (todayRec) {
        const existingTask = getTaskAssignedText(todayRec);
        if (existingTask) setTaskAssigned(existingTask);
      }
      setTodayBreaks(data.todayBreaks ?? []);
      setMaxBreakMinutes(data.maxBreakMinutes ?? 60);
      setTodayHoliday(data.todayHoliday ?? { isHoliday: false, isSunday: false, name: null });
      setRecentAtt(data.recentAttendance ?? []);
      setBalances(data.leaveBalances ?? []);
      setPendingLeaves(data.pendingLeaves ?? []);
      setMonthlyPct(data.monthlyAttendancePct ?? 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAction = async (
    action: 'check_in' | 'check_out' | 'start_break' | 'end_break',
    opts?: {
      confirmHolidayWork?: boolean;
      breakType?: 'main_break' | 'short_break';
      notes?: string;
      taskAssigned?: string;
    }
  ) => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          confirmHolidayWork: opts?.confirmHolidayWork ?? false,
          breakType: opts?.breakType,
          notes: opts?.notes,
          taskAssigned: opts?.taskAssigned,
        }),
      });
      const data = await res.json();
      if (res.status === 409 && data.requiresHolidayConfirm) {
        setHolidayConfirmOpen(true);
        return;
      }
      if (!res.ok) {
        toast({ title: 'Action blocked', description: data.error, type: 'error' });
        return;
      }
      const titles: Record<typeof action, string> = {
        check_in: 'Checked In!',
        check_out: 'Checked Out!',
        start_break: opts?.breakType === 'short_break' ? 'Short Break Started' : '1-Hour Break Started',
        end_break: 'Break Ended',
      };
      toast({
        title: titles[action],
        description: 'Server-verified timestamp saved.',
        type: 'success',
      });
      setHolidayConfirmOpen(false);
      setCheckoutConfirmOpen(false);
      setShortBreakModalOpen(false);
      load();
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveTaskDraft = async () => {
    if (!todayAtt) return;
    setSavingTask(true);
    try {
      const res = await fetch('/api/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_task',
          taskAssigned,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Could not save task', description: data.error, type: 'error' });
        return;
      }
      toast({
        title: 'Task Assigned Saved',
        description: data.pendingDbSync
          ? 'Draft kept ready and will be submitted cleanly when you Check Out.'
          : 'Your Task Assigned details are saved for today.',
        type: 'success',
      });
      if (!data.pendingDbSync) load();
    } finally {
      setSavingTask(false);
    }
  };

  if (loading) {
    return <Skeleton height={300} />;
  }

  const totalLeaveRemaining = balances.reduce(
    (sum, b) => sum + Math.max(0, Number(b.allocated_days) - Number(b.used_days) - Number(b.pending_days)),
    0
  );

  const activeBreak = todayBreaks.find((b) => !b.break_end_at) ?? null;
  const mainBreakMins = todayBreaks
    .filter((b) => (b.break_type || 'main_break') === 'main_break')
    .reduce((s, b) => s + (b.duration_minutes || 0), 0);
  const shortBreakMins = todayBreaks
    .filter((b) => b.break_type === 'short_break')
    .reduce((s, b) => s + (b.duration_minutes || 0), 0);

  const usedMainMins = todayAtt?.total_break_minutes ?? mainBreakMins;
  const usedShortMins = todayAtt?.short_break_minutes ?? shortBreakMins;
  const remainingBreakMins = Math.max(0, maxBreakMinutes - usedMainMins);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {todayHoliday.isHoliday && (
        <div
          className="glass-prism-sunset"
          style={{
            padding: '1rem 1.25rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <CalendarHeart size={20} />
            <div>
              <strong>Holiday Notice: {todayHoliday.name}</strong>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Today is a scheduled holiday. You can relax, or choose to check in if you want to continue working today.
              </div>
            </div>
          </div>
          {!todayAtt && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setHolidayConfirmOpen(true)}
            >
              Continue Work Today
            </button>
          )}
        </div>
      )}

      {/* Primary Check-In / Break / Check-Out Hero Card */}
      <div className="glass-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
            Today&apos;s Attendance & Break Controls
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.35rem', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800 }}>
              {todayAtt ? `Marked: ${todayAtt.status.replace(/_/g, ' ').toUpperCase()}` : 'Ready to Start Shift — Click Check In'}
            </h2>
            {todayAtt && <StatusBadge value={todayAtt.status} />}
            {activeBreak && (
              <span className="badge badge-warning">
                {activeBreak.break_type === 'short_break'
                  ? `Short Break: ${activeBreak.notes || 'Restroom / Loo'}`
                  : 'On 1-Hr Flexible Break'}
              </span>
            )}
          </div>
          {todayAtt?.check_in_at && (
            <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 4 }}>
              In: {new Date(todayAtt.check_in_at).toLocaleTimeString()}
              {todayAtt.check_out_at && ` · Out: ${new Date(todayAtt.check_out_at).toLocaleTimeString()}`}
              {` · 1-Hr Break: ${usedMainMins}/${maxBreakMinutes}m · Short/Loo Breaks: ${usedShortMins}m`}
            </div>
          )}
          {todayAtt && (
            <div
              style={{
                marginTop: '0.55rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.38rem 0.8rem',
                borderRadius: 999,
                fontSize: '0.8rem',
                fontWeight: 700,
                background:
                  todayAtt.approval_status === 'approved'
                    ? 'var(--success-bg)'
                    : todayAtt.approval_status === 'rejected'
                    ? 'var(--danger-bg)'
                    : 'var(--warning-bg)',
                color:
                  todayAtt.approval_status === 'approved'
                    ? 'var(--success)'
                    : todayAtt.approval_status === 'rejected'
                    ? 'var(--danger)'
                    : 'var(--warning)',
              }}
            >
              {todayAtt.approval_status === 'approved'
                ? `Accepted by ${todayAtt.approver?.full_name || 'Admin / Super Admin'}`
                : todayAtt.approval_status === 'rejected'
                ? `Rejected by ${todayAtt.approver?.full_name || 'Admin / Super Admin'}${todayAtt.approval_notes ? `: ${todayAtt.approval_notes}` : ''}`
                : 'Awaiting Admin / Super Admin Acceptance'}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {!todayAtt && (
            <button type="button" className="btn btn-primary" disabled={submitting} onClick={() => handleAction('check_in')}>
              <LogIn size={16} /> Check In Now
            </button>
          )}

          {todayAtt && todayAtt.check_in_at && !todayAtt.check_out_at && (
            <>
              {!activeBreak ? (
                <>
                  <button
                    type="button"
                    className="btn btn-aqua"
                    disabled={submitting}
                    onClick={() => handleAction('start_break', { breakType: 'main_break', notes: '1-Hour Flexible Break' })}
                  >
                    <Play size={15} /> 1-Hr Break ({remainingBreakMins}m left)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={submitting}
                    onClick={() => setShortBreakModalOpen(true)}
                  >
                    <Droplets size={15} /> Quick Break (Loo / 10–15m)
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={submitting}
                  onClick={() => handleAction('end_break')}
                >
                  <Square size={15} /> End Break
                </button>
              )}

              <button
                type="button"
                className="btn btn-success"
                disabled={submitting}
                onClick={() => setCheckoutConfirmOpen(true)}
              >
                <LogOut size={16} /> Check Out
              </button>
            </>
          )}

          {todayAtt?.check_out_at && (
            <span className="badge badge-success" style={{ padding: '0.5rem 0.9rem', fontSize: '0.84rem' }}>
              <CheckCircle2 size={15} /> Shift Completed Today
            </span>
          )}
        </div>
      </div>

      <div className="grid-stats">
        <StatCard
          label="Today Working Hours"
          value={`${((todayAtt?.working_minutes ?? 0) / 60).toFixed(1)}h`}
          icon={<Clock size={18} />}
          tone="info"
        />
        <StatCard
          label="1-Hr Break Balance"
          value={`${remainingBreakMins}m`}
          hint={`${usedMainMins}m main · ${usedShortMins}m short/loo`}
          icon={<Coffee size={18} />}
          tone="purple"
          hoverTitle="Today's Break Log"
          hoverContent={
            todayBreaks.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>No breaks taken today.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
                {todayBreaks.map((b) => (
                  <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <span>
                      {b.break_type === 'short_break' ? 'Short: ' : 'Main: '}
                      {new Date(b.break_start_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      {' → '}
                      {b.break_end_at ? new Date(b.break_end_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Active'}
                    </span>
                    <strong>{b.break_end_at ? `${b.duration_minutes}m` : 'Running'}</strong>
                  </div>
                ))}
              </div>
            )
          }
        />
        <StatCard
          label="Monthly Attendance"
          value={`${monthlyPct}%`}
          icon={<Award size={18} />}
          tone="success"
        />
        <StatCard
          label="Leave Balance"
          value={`${totalLeaveRemaining}d`}
          hint={`${pendingLeaves.length} pending requests`}
          icon={<CalendarOff size={18} />}
          tone="warning"
        />
      </div>

      {todayBreaks.length > 0 && (
        <div className="glass-card" style={{ padding: '1rem 1.25rem' }}>
          <div style={{ fontWeight: 700, marginBottom: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Coffee size={16} /> Today&apos;s Break Timeline (1-Hr Main: {usedMainMins}/{maxBreakMinutes}m · Short/Loo: {usedShortMins}m)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            {todayBreaks.map((b) => (
              <div key={b.id} className="glass-panel" style={{ padding: '0.55rem 0.9rem', fontSize: '0.82rem' }}>
                <span className={`badge ${b.break_type === 'short_break' ? 'badge-info' : 'badge-purple'}`} style={{ marginRight: 8 }}>
                  {b.break_type === 'short_break' ? (b.notes || 'Short Break') : '1-Hr Break'}
                </span>
                <strong>
                  {new Date(b.break_start_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {' – '}
                  {b.break_end_at ? new Date(b.break_end_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Active'}
                </strong>
                {b.break_end_at && ` (${b.duration_minutes}m)`}
              </div>
            ))}
          </div>
        </div>
      )}

      {todayAtt && (
        <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <FileText size={16} /> Today&apos;s Task Assigned
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Enter detailed project tasks and work items completed today. Hovering in tables shows full details and Super Admin exports include it in Excel reports.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() =>
                  setTaskAssigned((prev) =>
                    prev ? `${prev.replace(/\s+$/, '')}\n• ` : '• '
                  )
                }
              >
                + Bullet Line
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() =>
                  setTaskAssigned((prev) => {
                    const num =
                      prev
                        .split('\n')
                        .filter((l) => /^\s*\d+\./.test(l)).length + 1;
                    return prev ? `${prev.replace(/\s+$/, '')}\n${num}. ` : `${num}. `;
                  })
                }
              >
                + Numbered Line
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={savingTask}
                onClick={handleSaveTaskDraft}
              >
                <Save size={14} /> {savingTask ? 'Saving...' : 'Save Task Details'}
              </button>
            </div>
          </div>
          <textarea
            className="form-textarea"
            rows={7}
            value={taskAssigned}
            onChange={(e) => setTaskAssigned(e.target.value)}
            placeholder={`Press Enter after each line (all bullets & line breaks stay one below another in Excel):\n• Worked on Invoice Generator UI\n• Tested salary calculation module\n• Fixed reported API bugs`}
            style={{ lineHeight: 1.6, resize: 'vertical', minHeight: 160, whiteSpace: 'pre-wrap' }}
          />
        </div>
      )}

      <div className="glass-card" style={{ padding: 0 }}>
        <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--glass-border)', fontWeight: 700 }}>
          Recent Attendance History
        </div>
        {recentAtt.length === 0 ? (
          <EmptyState title="No history yet" description="Your daily check-ins will appear here." />
        ) : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Check In</th>
                  <th>Check Out</th>
                  <th>1-Hr Break</th>
                  <th>Short / Loo</th>
                  <th>Hours</th>
                  <th>Task Assigned</th>
                  <th>Status</th>
                  <th>Admin Acceptance</th>
                </tr>
              </thead>
              <tbody>
                {recentAtt.map((r) => (
                  <tr key={r.id}>
                    <td>{r.work_date}</td>
                    <td>{r.check_in_at ? new Date(r.check_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                    <td>{r.check_out_at ? new Date(r.check_out_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                    <td>{r.total_break_minutes ?? 0}m</td>
                    <td>{r.short_break_minutes ?? 0}m</td>
                    <td>{(r.working_minutes / 60).toFixed(1)}h</td>
                    <td>
                      <TaskAssignedHoverCell taskText={getTaskAssignedText(r)} title={`Task Assigned · ${r.work_date}`} />
                    </td>
                    <td><StatusBadge value={r.status} /></td>
                    <td>
                      <StatusBadge value={r.approval_status === 'approved' ? 'accepted' : (r.approval_status || 'pending')} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick 10-15 Min Short Break Modal (Loo / Toilet / Tea / Personal) */}
      <Modal
        open={shortBreakModalOpen}
        onClose={() => setShortBreakModalOpen(false)}
        title="Start Quick Short Break (10–15 min)"
        subtitle="Tracked separately in DB without deducting from your 1-hour main break allowance."
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {['Restroom / Loo', 'Tea / Water', 'Quick Call', 'Personal Errand'].map((preset) => (
              <button
                key={preset}
                type="button"
                className={`btn btn-sm ${shortBreakReason === preset ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setShortBreakReason(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
          <div className="form-group">
            <label className="form-label">Break Reason / Note</label>
            <input
              className="form-input"
              value={shortBreakReason}
              onChange={(e) => setShortBreakReason(e.target.value)}
              placeholder="e.g. Restroom / Loo, Water break..."
            />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={submitting}
            onClick={() =>
              handleAction('start_break', {
                breakType: 'short_break',
                notes: shortBreakReason || 'Restroom / Loo',
              })
            }
          >
            <Play size={15} /> Start Quick Break Now
          </button>
        </div>
      </Modal>

      {/* Check-Out Confirmation Popup with Big Task Assigned Textbox */}
      <Modal
        open={checkoutConfirmOpen}
        onClose={() => setCheckoutConfirmOpen(false)}
        title="Do you want to Check Out?"
        subtitle="Confirm your check-out for today and enter your Task Assigned details below."
        maxWidth={680}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
          <div
            className="glass-panel"
            style={{
              padding: '0.75rem 0.9rem',
              fontSize: '0.84rem',
              color: 'var(--text-secondary)',
            }}
          >
            Any active break will be closed automatically, and once checked out you cannot check in again today.
          </div>

          <div className="form-group">
            <label className="form-label" style={{ fontWeight: 700 }}>
              Task Assigned / Daily Work Summary
            </label>
            <textarea
              className="form-textarea"
              rows={9}
              value={taskAssigned}
              onChange={(e) => setTaskAssigned(e.target.value)}
              placeholder={`Enter all tasks you worked on today...\n\nExample:\nPROJECT NAME\n1. Completed module updates...\n2. Verified workflow & fixed issues...`}
              style={{ lineHeight: 1.5, resize: 'vertical', minHeight: 190 }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={() => setCheckoutConfirmOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-success"
              disabled={submitting}
              onClick={() => handleAction('check_out', { taskAssigned })}
            >
              <LogOut size={15} /> {submitting ? 'Checking Out...' : 'Yes, Check Out Now'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Sunday / Holiday Work Confirmation */}
      <ConfirmModal
        open={holidayConfirmOpen}
        onClose={() => setHolidayConfirmOpen(false)}
        onConfirm={() => handleAction('check_in', { confirmHolidayWork: true })}
        loading={submitting}
        title={`Work on ${todayHoliday.name || 'Holiday'}?`}
        message={`Today is ${todayHoliday.name || 'a scheduled holiday'}. Do you want to continue and record your attendance for today anyway?`}
        confirmLabel="Yes, Check In Today"
      />
    </div>
  );
}

export function EmployeeHistoryView() {
  const { toast } = useToast();
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [corrTarget, setCorrTarget] = useState<AttendanceRecord | null>(null);
  const [corrReason, setCorrReason] = useState('');
  const [corrStatus, setCorrStatus] = useState('present');

  useEffect(() => {
    fetch('/api/attendance?range=month', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => setRecords(d.attendance ?? []))
      .finally(() => setLoading(false));
  }, []);

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrTarget) return;
    const res = await fetch('/api/attendance/corrections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attendanceId: corrTarget.id,
        requestedStatus: corrStatus,
        reason: corrReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Request failed', description: data.error, type: 'error' });
      return;
    }
    toast({ title: 'Correction Requested', description: 'Sent to Super Admin for review.', type: 'success' });
    setCorrTarget(null);
    setCorrReason('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>My Attendance History</h1>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
          Monthly attendance log with 1-hr and short/loo break durations.
        </p>
      </div>

      <div className="glass-card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ padding: '1.25rem' }}><Skeleton height={160} /></div>
        ) : records.length === 0 ? (
          <EmptyState title="No records this month" description="Check in daily to populate your attendance history." />
        ) : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Check In</th>
                  <th>Check Out</th>
                  <th>1-Hr Break</th>
                  <th>Short / Loo</th>
                  <th>Working Hours</th>
                  <th>Task Assigned</th>
                  <th>Status</th>
                  <th>Admin Acceptance</th>
                  <th>Correction</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id}>
                    <td>{r.work_date}</td>
                    <td>{r.check_in_at ? new Date(r.check_in_at).toLocaleTimeString() : '—'}</td>
                    <td>{r.check_out_at ? new Date(r.check_out_at).toLocaleTimeString() : '—'}</td>
                    <td>{r.total_break_minutes ?? 0}m</td>
                    <td>{r.short_break_minutes ?? 0}m</td>
                    <td>{(r.working_minutes / 60).toFixed(2)}h</td>
                    <td>
                      <TaskAssignedHoverCell taskText={getTaskAssignedText(r)} title={`Task Assigned · ${r.work_date}`} />
                    </td>
                    <td><StatusBadge value={r.status} /></td>
                    <td>
                      <StatusBadge value={r.approval_status === 'approved' ? 'accepted' : (r.approval_status || 'pending')} />
                    </td>
                    <td>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCorrTarget(r)}>
                        <Edit3 size={13} /> Request Fix
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={Boolean(corrTarget)} onClose={() => setCorrTarget(null)} title="Request Attendance Correction">
        <form onSubmit={submitCorrection} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="form-group">
            <label className="form-label">Requested Status</label>
            <select className="form-select" value={corrStatus} onChange={(e) => setCorrStatus(e.target.value)}>
              <option value="present">Present</option>
              <option value="half_day">Half Day</option>
              <option value="on_leave">On Leave</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Explanation</label>
            <textarea className="form-textarea" rows={3} required value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder="Explain why this record needs Super Admin review..." />
          </div>
          <button type="submit" className="btn btn-primary">Submit to Super Admin</button>
        </form>
      </Modal>
    </div>
  );
}

export { ProfileWorkspace as EmployeeProfileView } from '@/components/profile/ProfileWorkspace';
