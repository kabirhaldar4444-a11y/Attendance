'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  UserPlus,
  Download,
  Upload,
  CheckCircle2,
  Edit3,
  Power,
  Trash2,
  KeyRound,
  Eye,
  EyeOff,
  Copy,
} from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, Pagination, Skeleton } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/ToastProvider';
import { useDebounce } from '@/hooks/useDebounce';
import type { AppRole, Department, Employee, Shift } from '@/types/database';

export function EmployeesManager({
  role,
  adminsOnly = false,
}: {
  role: AppRole;
  adminsOnly?: boolean;
}) {
  const { toast } = useToast();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 400);
  const [tab, setTab] = useState<'all' | 'pending'>('all');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [createOpen, setCreateOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<Employee | null>(null);
  const [editTarget, setEditTarget] = useState<Employee | null>(null);
  const [resetPwdTarget, setResetPwdTarget] = useState<Employee | null>(null);
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [resetConfirmPwd, setResetConfirmPwd] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(false);
  const [resettingPwd, setResettingPwd] = useState(false);
  const [resetErrorMsg, setResetErrorMsg] = useState<string | null>(null);
  const [resetSuccessInfo, setResetSuccessInfo] = useState<{
    name: string;
    email: string;
    password: string;
  } | null>(null);
  const [resetPageBanner, setResetPageBanner] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [formState, setFormState] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    role: adminsOnly ? 'admin' : 'employee',
    departmentId: '',
    shiftId: '',
    designation: 'Software Engineer',
    branchLocation: 'Headquarters',
    canApproveLeave: false,
    canAssistAttendance: false,
  });

  const canManage = role === 'superadmin' || role === 'admin';

  // Load metadata once
  useEffect(() => {
    Promise.all([fetch('/api/departments'), fetch('/api/settings')])
      .then(async ([deptRes, setRes]) => {
        const deptJson = await deptRes.json();
        const setJson = await setRes.json();
        const depts: Department[] = deptJson.departments ?? [];
        const shfts: Shift[] = setJson.shifts ?? [];
        setDepartments(depts);
        setShifts(shfts);
        if (depts[0]?.id) {
          setFormState((prev) => ({
            ...prev,
            departmentId: prev.departmentId || depts[0].id,
            shiftId: prev.shiftId || shfts[0]?.id || '',
          }));
        }
      })
      .catch(() => {});
  }, []);

  const loadEmployees = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({
          onboarding: tab === 'pending' ? 'pending_assignment' : 'all',
          page: String(page),
          pageSize: '20',
          adminsOnly: String(adminsOnly),
        });
        if (debouncedSearch.trim()) qs.set('q', debouncedSearch.trim());

        const res = await fetch(`/api/employees?${qs.toString()}`, {
          cache: 'no-store',
          signal,
        });
        const empJson = await res.json();
        setEmployees(empJson.employees ?? []);
        setTotalPages(empJson.totalPages ?? 1);
        setTotalCount(empJson.total ?? 0);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      } finally {
        setLoading(false);
      }
    },
    [tab, page, debouncedSearch, adminsOnly]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadEmployees(controller.signal);
    return () => controller.abort();
  }, [loadEmployees]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formState),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Create failed', description: data.error, type: 'error' });
      return;
    }
    toast({
      title: 'Account Created',
      description: data.temporaryPassword
        ? `Temp password: ${data.temporaryPassword}`
        : 'Employee onboarded and activated.',
      type: 'success',
    });
    setCreateOpen(false);
    loadEmployees();
  };

  const handleAssignPending = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget) return;
    const res = await fetch('/api/employees', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'assign_pending',
        profileId: assignTarget.profile_id,
        departmentId: formState.departmentId,
        shiftId: formState.shiftId || null,
        designation: formState.designation,
        role: formState.role,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Assignment failed', description: data.error, type: 'error' });
      return;
    }
    toast({
      title: 'Employee Activated',
      description: 'Department & shift assigned. User can now access attendance.',
      type: 'success',
    });
    setAssignTarget(null);
    loadEmployees();
  };

  const handleUpdateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    const res = await fetch('/api/employees', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: editTarget.profile_id,
        fullName: formState.fullName,
        phone: formState.phone,
        departmentId: formState.departmentId,
        shiftId: formState.shiftId || null,
        designation: formState.designation,
        role: role === 'superadmin' ? formState.role : undefined,
        canApproveLeave: role === 'superadmin' ? formState.canApproveLeave : undefined,
        canAssistAttendance: role === 'superadmin' ? formState.canAssistAttendance : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Update failed', description: data.error, type: 'error' });
      return;
    }
    toast({ title: 'Profile Updated', type: 'success' });
    setEditTarget(null);
    loadEmployees();
  };

  const handleToggleActive = async (emp: Employee) => {
    const p = Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles;
    const res = await fetch('/api/employees', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: emp.profile_id,
        isActive: !p?.is_active,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Action blocked', description: data.error, type: 'error' });
      return;
    }
    toast({ title: p?.is_active ? 'Account Deactivated' : 'Account Activated', type: 'info' });
    loadEmployees();
  };

  const handleDeleteEmployee = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/employees?profileId=${encodeURIComponent(deleteTarget.profile_id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Delete failed', description: data.error, type: 'error' });
        return;
      }
      toast({ title: 'Employee Removed', description: 'Record archived and account deactivated.', type: 'success' });
      setDeleteTarget(null);
      loadEmployees();
    } finally {
      setDeleting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwdTarget) return;
    setResetErrorMsg(null);
    if (resetNewPwd.length < 6) {
      const msg = 'Password must be at least 6 characters.';
      setResetErrorMsg(msg);
      toast({ title: 'Password too short', description: msg, type: 'error' });
      return;
    }
    if (resetNewPwd !== resetConfirmPwd) {
      const msg = 'New password and confirmation do not match.';
      setResetErrorMsg(msg);
      toast({ title: 'Mismatch', description: msg, type: 'error' });
      return;
    }
    setResettingPwd(true);
    try {
      const res = await fetch('/api/employees/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: resetPwdTarget.profile_id,
          newPassword: resetNewPwd,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const errText = data.error || 'Could not reset password.';
        setResetErrorMsg(errText);
        toast({ title: 'Reset failed', description: errText, type: 'error' });
        return;
      }
      const p = Array.isArray(resetPwdTarget.profiles)
        ? resetPwdTarget.profiles[0]
        : resetPwdTarget.profiles;
      const targetName = p?.full_name || 'User';
      const targetEmail = p?.email || '';
      setResetSuccessInfo({
        name: targetName,
        email: targetEmail,
        password: resetNewPwd,
      });
      setResetPageBanner(
        `Password reset successfully for ${targetName} (${targetEmail}). They can now sign in with the new password.`
      );
      toast({
        title: 'Password Reset Successfully',
        description: `${targetName} can now sign in with the new password.`,
        type: 'success',
      });
    } catch {
      const msg = 'Network error while resetting password.';
      setResetErrorMsg(msg);
      toast({ title: 'Reset failed', description: msg, type: 'error' });
    } finally {
      setResettingPwd(false);
    }
  };

  const handleExportExcel = async () => {
    const [XLSX, res] = await Promise.all([
      import('xlsx'),
      fetch(`/api/employees?all=true&adminsOnly=${adminsOnly}&q=${encodeURIComponent(debouncedSearch)}`),
    ]);
    const json = await res.json();
    const list: Employee[] = json.employees ?? employees;
    const rows = list.map((e) => {
      const p = Array.isArray(e.profiles) ? e.profiles[0] : e.profiles;
      return {
        Code: e.employee_code,
        Name: p?.full_name || '',
        Email: p?.email || '',
        Role: p?.role || '',
        Department: e.departments?.name || 'Unassigned',
        Designation: e.designation,
        Onboarding: p?.onboarding_status || '',
        Status: p?.is_active ? 'Active' : 'Inactive',
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Employees');
    XLSX.writeFile(wb, 'employees_directory.xlsx');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const XLSX = await import('xlsx');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const jsonRows = XLSX.utils.sheet_to_json<{
      fullName?: string;
      name?: string;
      email?: string;
      phone?: string;
      designation?: string;
      departmentCode?: string;
    }>(sheet);

    const normalized = jsonRows.map((r) => ({
      fullName: r.fullName || r.name || '',
      email: r.email || '',
      phone: r.phone ? String(r.phone) : '',
      designation: r.designation || 'Associate',
      departmentCode: r.departmentCode || '',
    }));

    const res = await fetch('/api/employees/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: normalized }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Import failed', description: data.error, type: 'error' });
    } else {
      toast({ title: 'Import Complete', description: `Created: ${data.created}, Failed: ${data.failed}`, type: 'success' });
      loadEmployees();
    }
    e.target.value = '';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>
            {adminsOnly ? 'Administrator Accounts' : 'Employee Directory & Onboarding'}
          </h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {totalCount} record(s) · Debounced search & paginated server loading
          </p>
        </div>

        {canManage && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-aqua btn-sm" onClick={handleExportExcel}>
              <Download size={15} /> Export Excel
            </button>
            {!adminsOnly && (
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={15} /> Import CSV/XLSX
                <input type="file" accept=".csv,.xlsx,.xls" hidden onChange={handleImportFile} />
              </label>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setFormState((prev) => ({
                  ...prev,
                  fullName: '',
                  email: '',
                  phone: '',
                  password: '',
                  role: adminsOnly ? 'admin' : 'employee',
                }));
                setCreateOpen(true);
              }}
            >
              <UserPlus size={15} /> {adminsOnly ? 'Add Admin' : 'Add Employee'}
            </button>
          </div>
        )}
      </div>

      {resetPageBanner && (
        <div
          className="glass-card"
          style={{
            padding: '0.85rem 1rem',
            borderColor: 'var(--success)',
            background: 'var(--success-bg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem', fontWeight: 600 }}>
            <CheckCircle2 size={17} color="var(--success)" />
            <span>{resetPageBanner}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setResetPageBanner(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="glass-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        {!adminsOnly && canManage && (
          <div className="liquid-tabs">
            <button
              type="button"
              className={`liquid-tab ${tab === 'all' ? 'active' : ''}`}
              onClick={() => {
                setPage(1);
                setTab('all');
              }}
            >
              All Employees
            </button>
            <button
              type="button"
              className={`liquid-tab ${tab === 'pending' ? 'active' : ''}`}
              onClick={() => {
                setPage(1);
                setTab('pending');
              }}
            >
              Pending Assignment
            </button>
          </div>
        )}

        <div style={{ position: 'relative', minWidth: 240, flex: '1 1 260px', maxWidth: 400 }}>
          <Search size={15} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            className="form-input"
            style={{ paddingLeft: 38 }}
            placeholder="Search by name, email, or EMP code..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </div>
      </div>

      <div className="glass-card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} height={42} />
            ))}
          </div>
        ) : employees.length === 0 ? (
          <EmptyState
            title={tab === 'pending' ? 'No pending signups' : 'No employees found'}
            description={
              tab === 'pending'
                ? 'All newly registered users have been assigned to a department.'
                : 'Adjust your search filter or add a new employee.'
            }
          />
        ) : (
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Code</th>
                  <th>Role</th>
                  <th>Department</th>
                  <th>Shift</th>
                  <th>Onboarding</th>
                  <th>Account</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {employees.map((emp) => {
                  const p = Array.isArray(emp.profiles) ? emp.profiles[0] : emp.profiles;
                  const isPending = p?.onboarding_status === 'pending_assignment';
                  return (
                    <tr key={emp.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p?.full_name || '—'}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{p?.email}</div>
                      </td>
                      <td><code>{emp.employee_code}</code></td>
                      <td><StatusBadge value={p?.role || 'employee'} /></td>
                      <td>
                        {emp.departments?.name || (
                          <span style={{ color: 'var(--warning)', fontWeight: 600 }}>Unassigned</span>
                        )}
                      </td>
                      <td>{emp.shifts?.name || 'Default'}</td>
                      <td><StatusBadge value={p?.onboarding_status || 'pending_assignment'} /></td>
                      <td><StatusBadge value={p?.is_active ? 'active' : 'inactive'} /></td>
                      {canManage && (
                        <td>
                          <div style={{ display: 'flex', gap: '0.4rem' }}>
                            {isPending ? (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => {
                                  setFormState((prev) => ({
                                    ...prev,
                                    designation: 'Associate',
                                    role: 'employee',
                                  }));
                                  setAssignTarget(emp);
                                }}
                              >
                                <CheckCircle2 size={14} /> Assign & Activate
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    setFormState({
                                      fullName: p?.full_name || '',
                                      email: p?.email || '',
                                      phone: p?.phone || '',
                                      password: '',
                                      role: p?.role || 'employee',
                                      departmentId: emp.department_id || departments[0]?.id || '',
                                      shiftId: emp.shift_id || '',
                                      designation: emp.designation,
                                      branchLocation: emp.branch_location || 'Headquarters',
                                      canApproveLeave: p?.can_approve_leave || false,
                                      canAssistAttendance: p?.can_assist_attendance || false,
                                    });
                                    setEditTarget(emp);
                                  }}
                                >
                                  <Edit3 size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => handleToggleActive(emp)}
                                  title={p?.is_active ? 'Deactivate' : 'Activate'}
                                >
                                  <Power size={14} />
                                </button>
                                {role === 'superadmin' && (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => {
                                        setResetPwdTarget(emp);
                                        setResetNewPwd('');
                                        setResetConfirmPwd('');
                                        setResetErrorMsg(null);
                                        setResetSuccessInfo(null);
                                        setShowResetPwd(false);
                                      }}
                                      title="Reset Password"
                                    >
                                      <KeyRound size={14} /> Reset Pwd
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-sm"
                                      onClick={() => setDeleteTarget(emp)}
                                      title="Delete Employee"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </>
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

      {/* Create Employee Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={adminsOnly ? 'Create Administrator' : 'Add New Employee'}>
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <input className="form-input" required value={formState.fullName} onChange={(e) => setFormState({ ...formState, fullName: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Email</label>
              <input type="email" className="form-input" required value={formState.email} onChange={(e) => setFormState({ ...formState, email: e.target.value })} />
            </div>
          </div>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Role</label>
              <select className="form-select" value={formState.role} onChange={(e) => setFormState({ ...formState, role: e.target.value })}>
                <option value="employee">Employee</option>
                <option value="staff">Staff</option>
                {role === 'superadmin' && <option value="admin">Admin</option>}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Department</label>
              <select className="form-select" required value={formState.departmentId} onChange={(e) => setFormState({ ...formState, departmentId: e.target.value })}>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Shift</label>
              <select className="form-select" value={formState.shiftId} onChange={(e) => setFormState({ ...formState, shiftId: e.target.value })}>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)})</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Designation</label>
              <input className="form-input" required value={formState.designation} onChange={(e) => setFormState({ ...formState, designation: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Initial Password (Optional - auto-generated if empty)</label>
            <input type="password" className="form-input" value={formState.password} onChange={(e) => setFormState({ ...formState, password: e.target.value })} />
          </div>
          <button type="submit" className="btn btn-primary">Create & Activate Account</button>
        </form>
      </Modal>

      {/* Assign Pending Signup Modal */}
      <Modal
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title="Assign Department & Activate Account"
        subtitle="Unlocks employee dashboard, attendance check-in, and leave applications."
      >
        <form onSubmit={handleAssignPending} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="form-group">
            <label className="form-label">Department</label>
            <select className="form-select" required value={formState.departmentId} onChange={(e) => setFormState({ ...formState, departmentId: e.target.value })}>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Shift</label>
            <select className="form-select" value={formState.shiftId} onChange={(e) => setFormState({ ...formState, shiftId: e.target.value })}>
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Designation</label>
              <input className="form-input" required value={formState.designation} onChange={(e) => setFormState({ ...formState, designation: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Role</label>
              <select className="form-select" value={formState.role} onChange={(e) => setFormState({ ...formState, role: e.target.value })}>
                <option value="employee">Employee</option>
                <option value="staff">Staff</option>
                {role === 'superadmin' && <option value="admin">Admin</option>}
              </select>
            </div>
          </div>
          <button type="submit" className="btn btn-success">Approve, Assign & Activate</button>
        </form>
      </Modal>

      {/* Edit Employee Modal */}
      <Modal open={Boolean(editTarget)} onClose={() => setEditTarget(null)} title="Edit Employee Profile">
        <form onSubmit={handleUpdateEmployee} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <input className="form-input" required value={formState.fullName} onChange={(e) => setFormState({ ...formState, fullName: e.target.value })} />
            </div>
            <div className="form-group">
              <label className="form-label">Phone</label>
              <input className="form-input" value={formState.phone} onChange={(e) => setFormState({ ...formState, phone: e.target.value })} />
            </div>
          </div>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Department</label>
              <select className="form-select" value={formState.departmentId} onChange={(e) => setFormState({ ...formState, departmentId: e.target.value })}>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Shift</label>
              <select className="form-select" value={formState.shiftId} onChange={(e) => setFormState({ ...formState, shiftId: e.target.value })}>
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Designation</label>
            <input className="form-input" value={formState.designation} onChange={(e) => setFormState({ ...formState, designation: e.target.value })} />
          </div>
          {role === 'superadmin' && (
            <>
              <div className="form-group">
                <label className="form-label">Role</label>
                <select className="form-select" value={formState.role} onChange={(e) => setFormState({ ...formState, role: e.target.value })}>
                  <option value="employee">Employee</option>
                  <option value="staff">Staff</option>
                  <option value="admin">Admin</option>
                  <option value="superadmin">Super Admin</option>
                </select>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.86rem' }}>
                <input type="checkbox" checked={formState.canApproveLeave} onChange={(e) => setFormState({ ...formState, canApproveLeave: e.target.checked })} />
                Allow Admin to approve/reject leave applications
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.86rem' }}>
                <input type="checkbox" checked={formState.canAssistAttendance} onChange={(e) => setFormState({ ...formState, canAssistAttendance: e.target.checked })} />
                Allow Staff to assist with attendance marking
              </label>
            </>
          )}
          <button type="submit" className="btn btn-primary">Save Changes</button>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteEmployee}
        loading={deleting}
        danger
        title="Delete Employee Record?"
        message="This will remove the employee from active directories, revoke their JWT sessions, and preserve an immutable audit log entry."
        confirmLabel="Yes, Delete Employee"
      />

      {/* Super Admin Reset Password Modal */}
      <Modal
        open={Boolean(resetPwdTarget)}
        onClose={() => {
          setResetPwdTarget(null);
          setResetErrorMsg(null);
          setResetSuccessInfo(null);
        }}
        title="Reset Account Password"
        subtitle={
          resetPwdTarget
            ? `${
                (Array.isArray(resetPwdTarget.profiles)
                  ? resetPwdTarget.profiles[0]?.full_name
                  : resetPwdTarget.profiles?.full_name) || ''
              } (${
                (Array.isArray(resetPwdTarget.profiles)
                  ? resetPwdTarget.profiles[0]?.email
                  : resetPwdTarget.profiles?.email) || ''
              })`
            : undefined
        }
      >
        {resetSuccessInfo ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div
              style={{
                padding: '0.9rem 1rem',
                borderRadius: 12,
                background: 'var(--success-bg)',
                border: '1px solid var(--success)',
                color: 'var(--text-primary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, color: 'var(--success)' }}>
                <CheckCircle2 size={17} /> Password Reset Successfully
              </div>
              <div style={{ fontSize: '0.84rem' }}>
                <strong>{resetSuccessInfo.name}</strong> ({resetSuccessInfo.email}) can now log in using the updated password below:
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  padding: '0.5rem 0.75rem',
                  borderRadius: 8,
                  background: 'var(--glass-bg-elevated)',
                  border: '1px solid var(--glass-border)',
                  marginTop: '0.2rem',
                }}
              >
                <code style={{ fontWeight: 700, fontSize: '0.92rem' }}>{resetSuccessInfo.password}</code>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(resetSuccessInfo.password);
                    toast({ title: 'Copied', description: 'New password copied to clipboard.', type: 'info' });
                  }}
                >
                  <Copy size={13} /> Copy
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setResetPwdTarget(null);
                  setResetSuccessInfo(null);
                  setResetNewPwd('');
                  setResetConfirmPwd('');
                }}
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleResetPassword} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {resetErrorMsg && (
              <div
                style={{
                  padding: '0.75rem 0.9rem',
                  borderRadius: 10,
                  background: 'var(--danger-bg)',
                  border: '1px solid var(--danger)',
                  color: 'var(--danger)',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                }}
              >
                {resetErrorMsg}
              </div>
            )}

            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" style={{ marginBottom: 0 }}>New Password</label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '0.15rem 0.5rem', fontSize: '0.75rem' }}
                  onClick={() => {
                    const generated = `Pulse@${Math.random().toString(36).slice(2, 6).toUpperCase()}${Math.floor(10 + Math.random() * 89)}`;
                    setResetNewPwd(generated);
                    setResetConfirmPwd(generated);
                    setShowResetPwd(true);
                  }}
                >
                  Generate Password
                </button>
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type={showResetPwd ? 'text' : 'password'}
                  className="form-input"
                  style={{ paddingRight: 40 }}
                  required
                  minLength={6}
                  placeholder="Enter new password (min 6 characters)"
                  value={resetNewPwd}
                  onChange={(e) => setResetNewPwd(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setShowResetPwd((v) => !v)}
                  aria-label="Toggle password visibility"
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    padding: 4,
                    cursor: 'pointer',
                  }}
                >
                  {showResetPwd ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">Confirm New Password</label>
              <input
                type={showResetPwd ? 'text' : 'password'}
                className="form-input"
                required
                minLength={6}
                placeholder="Re-enter new password"
                value={resetConfirmPwd}
                onChange={(e) => setResetConfirmPwd(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setResetPwdTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={resettingPwd}>
                <KeyRound size={15} /> {resettingPwd ? 'Resetting...' : 'Reset Password'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
