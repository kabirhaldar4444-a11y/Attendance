'use client';

import React, { useEffect, useState } from 'react';
import { Building2, Plus, Edit3, Users, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState, Skeleton } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/ToastProvider';
import type { AppRole } from '@/types/database';

interface DeptItem {
  id: string;
  name: string;
  code: string;
  description: string | null;
  is_active: boolean;
  employeeCount: number;
  head?: { id: string; full_name: string; email: string } | null;
}

export function DepartmentsManager({ role }: { role: AppRole }) {
  const { toast } = useToast();
  const [departments, setDepartments] = useState<DeptItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DeptItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeptItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState({ name: '', code: '', description: '' });

  const loadDepts = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/departments', { cache: 'no-store' });
      const data = await res.json();
      setDepartments(data.departments ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDepts();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/departments', {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(editing ? { id: editing.id, ...form } : form),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Operation failed', description: data.error, type: 'error' });
      return;
    }
    toast({ title: editing ? 'Department updated' : 'Department created', type: 'success' });
    setModalOpen(false);
    setEditing(null);
    loadDepts();
  };

  const handleDeleteDept = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/departments?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Delete failed', description: data.error, type: 'error' });
        return;
      }
      toast({ title: 'Department Deleted', type: 'success' });
      setDeleteTarget(null);
      loadDepts();
    } finally {
      setDeleting(false);
    }
  };

  const canManage = role === 'superadmin' || role === 'admin';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>Department Management</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Configure organization departments, heads, and workforce distribution
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setEditing(null);
              setForm({ name: '', code: '', description: '' });
              setModalOpen(true);
            }}
          >
            <Plus size={15} /> Create Department
          </button>
        )}
      </div>

      {loading ? (
        <div className="grid-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} height={140} />
          ))}
        </div>
      ) : departments.length === 0 ? (
        <div className="glass-card">
          <EmptyState
            title="No departments found"
            description="Create a department or connect Supabase in .env.local and run supabase/master_schema.sql to load default departments."
          />
        </div>
      ) : (
        <div className="grid-3">
          {departments.map((d) => (
            <div key={d.id} className="glass-card glass-card-interactive" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.85rem' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                  <span className="badge badge-info">{d.code}</span>
                  <StatusBadge value={d.is_active ? 'active' : 'inactive'} />
                </div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Building2 size={17} color="var(--accent-primary)" /> {d.name}
                </h3>
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
                  {d.description || 'Enterprise department'}
                </p>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.75rem', borderTop: '1px solid var(--glass-border)' }}>
                <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Users size={14} /> {d.employeeCount} employees
                </span>
                {canManage && (
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setEditing(d);
                        setForm({ name: d.name, code: d.code, description: d.description || '' });
                        setModalOpen(true);
                      }}
                    >
                      <Edit3 size={13} /> Edit
                    </button>
                    {role === 'superadmin' && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setDeleteTarget(d)}
                        title="Delete Department"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Department' : 'Create Department'}>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="form-group">
            <label className="form-label">Department Name</label>
            <input className="form-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="form-group">
            <label className="form-label">Short Code</label>
            <input className="form-input" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
          </div>
          <div className="form-group">
            <label className="form-label">Description</label>
            <textarea className="form-textarea" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <button type="submit" className="btn btn-primary">{editing ? 'Update Department' : 'Create Department'}</button>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteDept}
        loading={deleting}
        danger
        title="Delete Department?"
        message={`Delete "${deleteTarget?.name || ''}"? This archives the department and records an audit entry.`}
        confirmLabel="Yes, Delete Department"
      />
    </div>
  );
}

