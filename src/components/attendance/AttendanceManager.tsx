'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { CheckSquare, Users, Edit3, CheckCircle2, Search, Trash2, Check, X, Plus, Clock, Coffee, FileSpreadsheet } from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, Pagination, Skeleton } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/ToastProvider';
import { useDebounce } from '@/hooks/useDebounce';
import { TaskAssignedHoverCell } from '@/components/attendance/TaskAssignedHoverCell';
import {
  exportAttendanceTemplateFile,
  formatLoginHourDisplay,
  getTaskAssignedText,
} from '@/lib/attendance-export';
import type { AppRole, AttendanceRecord, AttendanceStatus, Department, Employee } from '@/types/database';

export function AttendanceManager({ role }: { role: AppRole }) {
  const { toast } = useToast();
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);

  const [range, setRange] = useState('today');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 400);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Bulk Attendance State (lazy-loaded when modal opens)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [loadingBulkEmps, setLoadingBulkEmps] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDate, setBulkDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [bulkStatus, setBulkStatus] = useState<AttendanceStatus>('present');
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [submittingBulk, setSubmittingBulk] = useState(false);

  // Super Admin Edit & Delete State
  const [editRecord, setEditRecord] = useState<AttendanceRecord | null>(null);
  const [editWorkDate, setEditWorkDate] = useState('');
  const [editCheckIn, setEditCheckIn] = useState('');
  const [editCheckOut, setEditCheckOut] = useState('');
  const [editStatus, setEditStatus] = useState<AttendanceStatus>('present');
  const [editApproval, setEditApproval] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [editMainBreak, setEditMainBreak] = useState('0');
  const [editShortBreak, setEditShortBreak] = useState('0');
  const [editWorkingMins, setEditWorkingMins] = useState('0');
  const [editOvertimeMins, setEditOvertimeMins] = useState('0');
  const [editIsLate, setEditIsLate] = useState(false);
  const [editIsEarly, setEditIsEarly] = useState(false);
  const [editNotes, setEditNotes] = useState('');
  const [editTaskAssigned, setEditTaskAssigned] = useState('');
  const [editBreaks, setEditBreaks] = useState<
    Array<{
      id: string;
      break_type: 'main_break' | 'short_break';
      startLocal: string;
      endLocal: string;
      duration_minutes: number;
      notes: string;
    }>
  >([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteRecord, setDeleteRecord] = useState<AttendanceRecord | null>(null);
  const [deletingRecord, setDeletingRecord] = useState(false);

  const toLocalDateTimeInput = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return format(d, "yyyy-MM-dd'T'HH:mm");
  };

  const recomputeWorkingFromTimes = (checkInStr: string, checkOutStr: string) => {
    if (!checkInStr || !checkOutStr) {
      setEditWorkingMins('0');
      return;
    }
    const startMs = new Date(checkInStr).getTime();
    const endMs = new Date(checkOutStr).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
      setEditWorkingMins(String(Math.floor((endMs - startMs) / 60000)));
    }
  };

  const syncBreakTotals = (
    nextBreaks: Array<{
      break_type: 'main_break' | 'short_break';
      duration_minutes: number;
    }>
  ) => {
    const mainSum = nextBreaks
      .filter((b) => b.break_type === 'main_break')
      .reduce((acc, b) => acc + Math.max(0, Number(b.duration_minutes) || 0), 0);
    const shortSum = nextBreaks
      .filter((b) => b.break_type === 'short_break')
      .reduce((acc, b) => acc + Math.max(0, Number(b.duration_minutes) || 0), 0);
    setEditMainBreak(String(mainSum));
    setEditShortBreak(String(shortSum));
  };

  const openEditModal = (r: AttendanceRecord) => {
    const isVirtual = Boolean(r.is_virtual_absent || r.id.startsWith('unmarked:'));
    setEditRecord(r);
    setEditWorkDate(r.work_date);
    setEditCheckIn(toLocalDateTimeInput(r.check_in_at));
    setEditCheckOut(toLocalDateTimeInput(r.check_out_at));
    setEditStatus(r.status);
    setEditApproval(isVirtual ? 'approved' : (r.approval_status || 'pending'));
    setEditMainBreak(String(r.total_break_minutes ?? 0));
    setEditShortBreak(String(r.short_break_minutes ?? 0));
    setEditWorkingMins(String(r.working_minutes ?? 0));
    setEditOvertimeMins(String(r.overtime_minutes ?? 0));
    setEditIsLate(Boolean(r.is_late));
    setEditIsEarly(Boolean(r.is_early_departure));
    setEditNotes(r.notes || '');
    setEditTaskAssigned(getTaskAssignedText(r));
    setEditBreaks(
      (r.attendance_breaks ?? []).map((b) => ({
        id: b.id,
        break_type: b.break_type === 'short_break' ? 'short_break' : 'main_break',
        startLocal: toLocalDateTimeInput(b.break_start_at),
        endLocal: toLocalDateTimeInput(b.break_end_at),
        duration_minutes: b.duration_minutes ?? 0,
        notes: b.notes || '',
      }))
    );
  };

  const canBulkMark = role === 'superadmin' || role === 'admin' || role === 'staff';
  const canEditExisting = role === 'superadmin';

  useEffect(() => {
    fetch('/api/departments')
      .then((r) => r.json())
      .then((d) => setDepartments(d.departments ?? []))
      .catch(() => {});
  }, []);

  const loadAttendance = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          range,
          status: statusFilter,
          page: String(page),
          pageSize: '25',
        });
        if (deptFilter) qs.set('departmentId', deptFilter);
        if (debouncedSearch.trim()) qs.set('q', debouncedSearch.trim());

        const res = await fetch(`/api/attendance?${qs.toString()}`, {
          cache: 'no-store',
          signal,
        });
        const attJson = await res.json();
        if (!res.ok) {
          toast({ title: 'Could not load attendance', description: attJson.error, type: 'error' });
          return;
        }
        setRecords(attJson.attendance ?? []);
        setTotalPages(attJson.totalPages ?? 1);
        setTotalCount(attJson.total ?? 0);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      } finally {
        setLoading(false);
      }
    },
    [range, deptFilter, statusFilter, debouncedSearch, page, toast]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadAttendance(controller.signal);
    return () => controller.abort();
  }, [loadAttendance]);

  const openBulkModal = async () => {
    setBulkOpen(true);
    if (employees.length === 0) {
      setLoadingBulkEmps(true);
      try {
        const res = await fetch('/api/employees?onboarding=active&all=true');
        const json = await res.json();
        setEmployees(json.employees ?? []);
      } finally {
        setLoadingBulkEmps(false);
      }
    }
  };

  const toggleSelect = (empId: string) => {
    setSelectedIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
  };

  const selectAllEligible = () => {
    setSelectedIds(employees.map((e) => e.id));
  };

  const handleBulkConfirm = async () => {
    setSubmittingBulk(true);
    try {
      const res = await fetch('/api/attendance/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeIds: selectedIds,
          workDate: bulkDate,
          status: bulkStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Bulk mark blocked', description: data.error, type: 'error' });
        return;
      }
      toast({
        title: 'Bulk Attendance Submitted',
        description: `Marked: ${data.summary.inserted} · Already recorded/skipped: ${data.summary.skipped}`,
        type: 'success',
      });
      setConfirmBulkOpen(false);
      setBulkOpen(false);
      setSelectedIds([]);
      loadAttendance();
    } finally {
      setSubmittingBulk(false);
    }
  };

  const handleSuperadminEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRecord) return;

    if (editCheckIn && editCheckOut && new Date(editCheckOut) < new Date(editCheckIn)) {
      toast({ title: 'Invalid time range', description: 'Check-out time must be after check-in time.', type: 'error' });
      return;
    }

    for (const b of editBreaks) {
      if (!b.startLocal) {
        toast({ title: 'Invalid break', description: 'Every break entry needs a start time.', type: 'error' });
        return;
      }
      if (b.endLocal && new Date(b.endLocal) < new Date(b.startLocal)) {
        toast({ title: 'Invalid break range', description: 'Break end time cannot be before start time.', type: 'error' });
        return;
      }
    }

    setSavingEdit(true);
    try {
      const res = await fetch('/api/attendance', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attendanceId: editRecord.id,
          employeeId: editRecord.employee_id,
          workDate: editWorkDate || editRecord.work_date,
          status: editStatus,
          approvalStatus: editApproval,
          checkInAt: editCheckIn ? new Date(editCheckIn).toISOString() : null,
          checkOutAt: editCheckOut ? new Date(editCheckOut).toISOString() : null,
          clearCheckIn: !editCheckIn,
          clearCheckOut: !editCheckOut,
          totalBreakMinutes: Math.max(0, Number(editMainBreak) || 0),
          shortBreakMinutes: Math.max(0, Number(editShortBreak) || 0),
          workingMinutes: Math.max(0, Number(editWorkingMins) || 0),
          overtimeMinutes: Math.max(0, Number(editOvertimeMins) || 0),
          isLate: editIsLate,
          isEarlyDeparture: editIsEarly,
          notes: editNotes,
          taskAssigned: editTaskAssigned,
          breaks: editBreaks.map((b) => ({
            break_type: b.break_type,
            break_start_at: new Date(b.startLocal).toISOString(),
            break_end_at: b.endLocal ? new Date(b.endLocal).toISOString() : null,
            duration_minutes: Math.max(0, Number(b.duration_minutes) || 0),
            notes: b.notes || null,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Edit failed', description: data.error, type: 'error' });
        return;
      }
      toast({
        title: 'Attendance Updated',
        description: 'Check-in, check-out, break time, and status saved to audit log.',
        type: 'success',
      });
      setEditRecord(null);
      loadAttendance();
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSuperadminDelete = async () => {
    if (!deleteRecord) return;
    setDeletingRecord(true);
    try {
      const res = await fetch(`/api/attendance?id=${encodeURIComponent(deleteRecord.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Delete failed', description: data.error, type: 'error' });
        return;
      }
      toast({ title: 'Attendance Deleted', description: 'Removed and preserved in audit log.', type: 'success' });
      setDeleteRecord(null);
      loadAttendance();
    } finally {
      setDeletingRecord(false);
    }
  };

  const handleReviewApproval = async (
    record: AttendanceRecord,
    decision: 'approved' | 'rejected'
  ) => {
    const res = await fetch('/api/attendance/approval', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        attendanceId: record.id,
        employeeProfileId: record.employees?.profile_id ?? null,
        decision,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Approval failed', description: data.error, type: 'error' });
      return;
    }
    toast({
      title: decision === 'approved' ? 'Attendance Accepted' : 'Attendance Rejected',
      description: 'Employee status updated & notification sent.',
      type: decision === 'approved' ? 'success' : 'warning',
    });
    loadAttendance();
  };

  const handleExportAttendanceExcel = async () => {
    const qs = new URLSearchParams({
      range,
      status: statusFilter,
      page: '1',
      pageSize: '100',
    });
    if (deptFilter) qs.set('departmentId', deptFilter);
    if (debouncedSearch.trim()) qs.set('q', debouncedSearch.trim());

    const res = await fetch(`/api/attendance?${qs.toString()}`, { cache: 'no-store' });
    const json = await res.json();
    const list: AttendanceRecord[] = res.ok ? json.attendance ?? records : records;
    await exportAttendanceTemplateFile(list, `attendance_sheet_${range}`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>Attendance Operations</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {totalCount} record(s) · Paginated register & atomic bulk marking
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {(role === 'superadmin' || role === 'admin') && (
            <button type="button" className="btn btn-aqua btn-sm" onClick={handleExportAttendanceExcel}>
              <FileSpreadsheet size={15} /> Export Excel
            </button>
          )}
          {canBulkMark && (
            <button type="button" className="btn btn-primary btn-sm" onClick={openBulkModal}>
              <CheckSquare size={15} /> Bulk Mark Attendance
            </button>
          )}
        </div>
      </div>

      <div className="glass-card" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
          <Search size={15} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            className="form-input"
            style={{ paddingLeft: 38 }}
            placeholder="Filter employee name or code..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </div>

        <select
          className="form-select"
          style={{ width: 'auto', minWidth: 140 }}
          value={range}
          onChange={(e) => {
            setPage(1);
            setRange(e.target.value);
          }}
        >
          <option value="today">Today</option>
          <option value="yesterday">Yesterday</option>
          <option value="week">This Week</option>
          <option value="month">This Month</option>
        </select>

        <select
          className="form-select"
          style={{ width: 'auto', minWidth: 170 }}
          value={deptFilter}
          onChange={(e) => {
            setPage(1);
            setDeptFilter(e.target.value);
          }}
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>

        <select
          className="form-select"
          style={{ width: 'auto', minWidth: 140 }}
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
        >
          <option value="all">All Statuses</option>
          <option value="present">Present</option>
          <option value="late">Late</option>
          <option value="half_day">Half Day</option>
          <option value="absent">Absent</option>
          <option value="on_leave">On Leave</option>
        </select>
      </div>

      <div className="glass-card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} height={40} />
            ))}
          </div>
        ) : records.length === 0 ? (
          <EmptyState
            title="No attendance records match your filters"
            description="Select employees with Bulk Mark Attendance or adjust the date range filter."
          />
        ) : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Department</th>
                  <th>Date</th>
                  <th>Check In</th>
                  <th>Check Out</th>
                  <th>Break Time</th>
                  <th>Hours</th>
                  <th>Task Assigned</th>
                  <th>Status</th>
                  <th>Approval</th>
                  <th>Via</th>
                  {(canEditExisting || role === 'admin') && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const emp = r.employees;
                  const prof = emp && (Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles);
                  const isVirtualAbsent = Boolean(r.is_virtual_absent || r.id.startsWith('unmarked:'));
                  return (
                    <tr key={r.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{prof?.full_name || '—'}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>{emp?.employee_code}</div>
                      </td>
                      <td>{r.departments?.name || '—'}</td>
                      <td>{r.work_date}</td>
                      <td>{r.check_in_at ? new Date(r.check_in_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td>{r.check_out_at ? new Date(r.check_out_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          Main: {r.total_break_minutes ?? 0}m · Short: {r.short_break_minutes ?? 0}m
                        </div>
                        {(r.attendance_breaks?.length ?? 0) > 0 && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                            {r.attendance_breaks!.map((b) => (
                              <div key={b.id}>
                                {b.break_type === 'short_break' ? `[${b.notes || 'Short'}] ` : '[1-Hr] '}
                                {new Date(b.break_start_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                {'–'}
                                {b.break_end_at
                                  ? new Date(b.break_end_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                  : 'Now'}
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>{formatLoginHourDisplay(r) || '0.0h'}</td>
                      <td>
                        <TaskAssignedHoverCell
                          taskText={getTaskAssignedText(r)}
                          title={`${prof?.full_name || 'Employee'} · ${r.work_date}`}
                        />
                      </td>
                      <td><StatusBadge value={r.status} /></td>
                      <td>
                        {isVirtualAbsent ? (
                          <span className="badge badge-neutral">Not Checked In</span>
                        ) : (
                          <StatusBadge value={r.approval_status === 'approved' ? 'accepted' : (r.approval_status || 'pending')} />
                        )}
                      </td>
                      <td>
                        <span className="badge badge-neutral">
                          {isVirtualAbsent ? 'Not Marked' : r.marked_via}
                        </span>
                      </td>
                      {(canEditExisting || role === 'admin') && (
                        <td>
                          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                            {!isVirtualAbsent && (r.approval_status || 'pending') === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-success btn-sm"
                                  onClick={() => handleReviewApproval(r, 'approved')}
                                  title="Accept Attendance"
                                >
                                  <Check size={14} /> Accept
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => handleReviewApproval(r, 'rejected')}
                                  title="Reject Attendance"
                                >
                                  <X size={14} />
                                </button>
                              </>
                            )}
                            {canEditExisting && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => openEditModal(r)}
                                >
                                  <Edit3 size={14} /> Edit
                                </button>
                                {!isVirtualAbsent && (
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    onClick={() => setDeleteRecord(r)}
                                    title="Delete Record"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />

      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Atomic Bulk Attendance"
        subtitle="Select individual, multiple, or all eligible employees. Duplicates are safely skipped."
        maxWidth={680}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Work Date</label>
              <input type="date" className="form-input" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Status</label>
              <select className="form-select" value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value as AttendanceStatus)}>
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="half_day">Half Day</option>
                <option value="absent">Absent</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              <Users size={14} style={{ verticalAlign: 'middle' }} /> {selectedIds.length} of {employees.length} selected
            </span>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={selectAllEligible}>
                Select All Eligible
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedIds([])}>
                Clear
              </button>
            </div>
          </div>

          <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--glass-border)', borderRadius: 14, padding: '0.5rem' }}>
            {loadingBulkEmps ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.5rem' }}>
                <Skeleton height={34} />
                <Skeleton height={34} />
              </div>
            ) : (
              employees.map((e) => {
                const p = Array.isArray(e.profiles) ? e.profiles[0] : e.profiles;
                const checked = selectedIds.includes(e.id);
                return (
                  <label
                    key={e.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.5rem 0.65rem',
                      borderRadius: 10,
                      cursor: 'pointer',
                      background: checked ? 'var(--info-bg)' : 'transparent',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <input type="checkbox" checked={checked} onChange={() => toggleSelect(e.id)} />
                      <span>
                        <strong>{p?.full_name}</strong>{' '}
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          ({e.employee_code} · {e.departments?.name})
                        </span>
                      </span>
                    </div>
                  </label>
                );
              })
            )}
          </div>

          <button
            type="button"
            className="btn btn-primary"
            disabled={selectedIds.length === 0}
            onClick={() => setConfirmBulkOpen(true)}
          >
            <CheckCircle2 size={16} /> Review & Submit ({selectedIds.length})
          </button>
        </div>
      </Modal>

      <ConfirmModal
        open={confirmBulkOpen}
        onClose={() => setConfirmBulkOpen(false)}
        onConfirm={handleBulkConfirm}
        loading={submittingBulk}
        title="Confirm Bulk Attendance Submission"
        message={`Mark ${selectedIds.length} selected employee(s) as "${bulkStatus}" for ${bulkDate}? Existing records for that date will not be overwritten.`}
        confirmLabel={`Confirm (${selectedIds.length} Employees)`}
      />

      <Modal
        open={Boolean(editRecord)}
        onClose={() => setEditRecord(null)}
        title="Super Admin Attendance Editor"
        subtitle={
          editRecord
            ? `${
                (Array.isArray(editRecord.employees?.profiles)
                  ? editRecord.employees?.profiles[0]?.full_name
                  : editRecord.employees?.profiles?.full_name) || 'Employee'
              } (${editRecord.employees?.employee_code || ''}) · Full time, break & status control`
            : undefined
        }
        maxWidth={760}
      >
        <form onSubmit={handleSuperadminEdit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="grid-3">
            <div className="form-group">
              <label className="form-label">Work Date</label>
              <input
                type="date"
                className="form-input"
                value={editWorkDate}
                onChange={(e) => setEditWorkDate(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">Status</label>
              <select
                className="form-select"
                value={editStatus}
                onChange={(e) => {
                  const next = e.target.value as AttendanceStatus;
                  setEditStatus(next);
                  setEditIsLate(next === 'late');
                }}
              >
                <option value="present">Present</option>
                <option value="late">Late</option>
                <option value="half_day">Half Day</option>
                <option value="absent">Absent</option>
                <option value="on_leave">On Leave</option>
                <option value="holiday">Holiday</option>
                <option value="weekend">Weekend</option>
              </select>
            </div>

            <div className="form-group">
              <label className="form-label">Approval Status</label>
              <select
                className="form-select"
                value={editApproval}
                onChange={(e) =>
                  setEditApproval(e.target.value as 'pending' | 'approved' | 'rejected')
                }
              >
                <option value="pending">Pending</option>
                <option value="approved">Accepted</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          <div
            style={{
              padding: '0.85rem',
              borderRadius: 14,
              border: '1px solid var(--glass-border)',
              background: 'var(--glass-bg)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.86rem' }}>
              <Clock size={15} /> Check-In, Check-Out & Working Hours
            </div>

            <div className="grid-2">
              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>Check-In Date & Time</label>
                  {editCheckIn && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '0.15rem 0.45rem', fontSize: '0.74rem' }}
                      onClick={() => {
                        setEditCheckIn('');
                        setEditWorkingMins('0');
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="datetime-local"
                  className="form-input"
                  value={editCheckIn}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditCheckIn(val);
                    recomputeWorkingFromTimes(val, editCheckOut);
                  }}
                />
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>Check-Out Date & Time</label>
                  {editCheckOut && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '0.15rem 0.45rem', fontSize: '0.74rem' }}
                      onClick={() => {
                        setEditCheckOut('');
                        setEditWorkingMins('0');
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="datetime-local"
                  className="form-input"
                  value={editCheckOut}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditCheckOut(val);
                    recomputeWorkingFromTimes(editCheckIn, val);
                  }}
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">
                  Working Minutes ({(Math.max(0, Number(editWorkingMins) || 0) / 60).toFixed(2)}h)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  className="form-input"
                  value={editWorkingMins}
                  onChange={(e) => setEditWorkingMins(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Overtime Minutes</label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  className="form-input"
                  value={editOvertimeMins}
                  onChange={(e) => setEditOvertimeMins(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div
            style={{
              padding: '0.85rem',
              borderRadius: 14,
              border: '1px solid var(--glass-border)',
              background: 'var(--glass-bg)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.86rem' }}>
                <Coffee size={15} /> Break Time & Break Timeline
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const baseDate = editWorkDate || format(new Date(), 'yyyy-MM-dd');
                  const startDefault = `${baseDate}T13:00`;
                  const endDefault = `${baseDate}T13:30`;
                  const next = [
                    ...editBreaks,
                    {
                      id: `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      break_type: 'main_break' as const,
                      startLocal: startDefault,
                      endLocal: endDefault,
                      duration_minutes: 30,
                      notes: '1-Hour Flexible Break',
                    },
                  ];
                  setEditBreaks(next);
                  syncBreakTotals(next);
                }}
              >
                <Plus size={14} /> Add Break Entry
              </button>
            </div>

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Main Break Total (Minutes)</label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  className="form-input"
                  value={editMainBreak}
                  onChange={(e) => setEditMainBreak(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Short / Restroom Break Total (Minutes)</label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  className="form-input"
                  value={editShortBreak}
                  onChange={(e) => setEditShortBreak(e.target.value)}
                />
              </div>
            </div>

            {editBreaks.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {editBreaks.map((brk, idx) => (
                  <div
                    key={brk.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(115px, 1fr) minmax(150px, 1.3fr) minmax(150px, 1.3fr) 76px minmax(110px, 1fr) auto',
                      gap: '0.45rem',
                      alignItems: 'center',
                      padding: '0.5rem',
                      borderRadius: 10,
                      border: '1px solid var(--glass-border)',
                    }}
                  >
                    <select
                      className="form-select"
                      value={brk.break_type}
                      onChange={(e) => {
                        const type = e.target.value as 'main_break' | 'short_break';
                        const next = editBreaks.map((item, i) =>
                          i === idx ? { ...item, break_type: type } : item
                        );
                        setEditBreaks(next);
                        syncBreakTotals(next);
                      }}
                    >
                      <option value="main_break">1-Hr Break</option>
                      <option value="short_break">Short / Loo</option>
                    </select>

                    <input
                      type="datetime-local"
                      className="form-input"
                      value={brk.startLocal}
                      onChange={(e) => {
                        const val = e.target.value;
                        const next = editBreaks.map((item, i) => {
                          if (i !== idx) return item;
                          let dur = item.duration_minutes;
                          if (val && item.endLocal) {
                            const s = new Date(val).getTime();
                            const en = new Date(item.endLocal).getTime();
                            if (!Number.isNaN(s) && !Number.isNaN(en) && en >= s) {
                              dur = Math.round((en - s) / 60000);
                            }
                          }
                          return { ...item, startLocal: val, duration_minutes: dur };
                        });
                        setEditBreaks(next);
                        syncBreakTotals(next);
                      }}
                    />

                    <input
                      type="datetime-local"
                      className="form-input"
                      value={brk.endLocal}
                      onChange={(e) => {
                        const val = e.target.value;
                        const next = editBreaks.map((item, i) => {
                          if (i !== idx) return item;
                          let dur = item.duration_minutes;
                          if (item.startLocal && val) {
                            const s = new Date(item.startLocal).getTime();
                            const en = new Date(val).getTime();
                            if (!Number.isNaN(s) && !Number.isNaN(en) && en >= s) {
                              dur = Math.round((en - s) / 60000);
                            }
                          }
                          return { ...item, endLocal: val, duration_minutes: dur };
                        });
                        setEditBreaks(next);
                        syncBreakTotals(next);
                      }}
                    />

                    <input
                      type="number"
                      min={0}
                      max={1440}
                      className="form-input"
                      title="Duration in minutes"
                      value={brk.duration_minutes}
                      onChange={(e) => {
                        const dur = Math.max(0, Number(e.target.value) || 0);
                        const next = editBreaks.map((item, i) =>
                          i === idx ? { ...item, duration_minutes: dur } : item
                        );
                        setEditBreaks(next);
                        syncBreakTotals(next);
                      }}
                    />

                    <input
                      type="text"
                      className="form-input"
                      placeholder="Note / reason"
                      value={brk.notes}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditBreaks(
                          editBreaks.map((item, i) =>
                            i === idx ? { ...item, notes: val } : item
                          )
                        );
                      }}
                    />

                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      title="Remove break entry"
                      onClick={() => {
                        const next = editBreaks.filter((_, i) => i !== idx);
                        setEditBreaks(next);
                        syncBreakTotals(next);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={editIsLate}
                onChange={(e) => setEditIsLate(e.target.checked)}
              />
              Mark as Late Arrival
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={editIsEarly}
                onChange={(e) => setEditIsEarly(e.target.checked)}
              />
              Mark as Early Departure
            </label>
          </div>

          <div className="form-group">
            <label className="form-label">Task Assigned (Employee Daily Work Details)</label>
            <textarea
              className="form-textarea"
              rows={5}
              placeholder="Detailed work & tasks completed..."
              value={editTaskAssigned}
              onChange={(e) => setEditTaskAssigned(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Correction Reason / Notes</label>
            <textarea
              className="form-textarea"
              rows={2}
              placeholder="Optional reason for audit trail..."
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEditRecord(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={savingEdit}>
              {savingEdit ? 'Saving...' : 'Save Attendance Correction'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteRecord)}
        onClose={() => setDeleteRecord(null)}
        onConfirm={handleSuperadminDelete}
        loading={deletingRecord}
        danger
        title="Delete Attendance Record?"
        message={`Delete attendance entry for ${deleteRecord?.work_date || ''}? The deleted payload will be preserved in audit_logs.`}
        confirmLabel="Yes, Delete Entry"
      />
    </div>
  );
}
