'use client';

import React, { useEffect, useState } from 'react';
import { Clock, Edit3, Trash2, Plus } from 'lucide-react';
import { Skeleton } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { useToast } from '@/components/ui/ToastProvider';
import type { Shift } from '@/types/database';

export default function AdminShiftsPage() {
  const { toast } = useToast();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [newShift, setNewShift] = useState({ name: '', startTime: '09:00:00', endTime: '18:00:00', gracePeriodMinutes: 15 });
  const [editShift, setEditShift] = useState<Shift | null>(null);
  const [deleteShift, setDeleteShift] = useState<Shift | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadShifts = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/settings', { cache: 'no-store' });
      const data = await res.json();
      setShifts(data.shifts ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadShifts();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'shift', ...newShift }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Create failed', description: data.error, type: 'error' });
      return;
    }
    toast({ title: 'Shift Created', type: 'success' });
    setNewShift({ name: '', startTime: '09:00:00', endTime: '18:00:00', gracePeriodMinutes: 15 });
    loadShifts();
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editShift) return;
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'update_shift',
        id: editShift.id,
        name: editShift.name,
        startTime: editShift.start_time,
        endTime: editShift.end_time,
        gracePeriodMinutes: editShift.grace_period_minutes,
        halfDayMinutes: editShift.half_day_minutes,
        fullDayMinutes: editShift.full_day_minutes,
        isDefault: editShift.is_default,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Update failed', description: data.error, type: 'error' });
      return;
    }
    toast({ title: 'Shift Updated', type: 'success' });
    setEditShift(null);
    loadShifts();
  };

  const handleDelete = async () => {
    if (!deleteShift) return;
    setDeleting(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'delete_shift', id: deleteShift.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Delete failed', description: data.error, type: 'error' });
        return;
      }
      toast({ title: 'Shift Deleted', type: 'success' });
      setDeleteShift(null);
      loadShifts();
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <Skeleton height={240} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>Shift Management</h1>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
          Create, edit, or delete organization shifts and grace periods
        </p>
      </div>

      <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        {shifts.map((s) => (
          <div key={s.id} className="glass-panel" style={{ padding: '0.75rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <div>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <Clock size={15} /> {s.name}
              </strong>{' '}
              {s.is_default && <span className="badge badge-info">Default</span>}
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)} (Grace {s.grace_period_minutes}m)
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditShift(s)}>
                <Edit3 size={14} /> Edit
              </button>
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleteShift(s)}>
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}

        <form onSubmit={handleAdd} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
          <input className="form-input" style={{ flex: 2 }} placeholder="New shift name" required value={newShift.name} onChange={(e) => setNewShift({ ...newShift, name: e.target.value })} />
          <input type="time" className="form-input" style={{ flex: 1 }} value={newShift.startTime.slice(0, 5)} onChange={(e) => setNewShift({ ...newShift, startTime: `${e.target.value}:00` })} />
          <input type="time" className="form-input" style={{ flex: 1 }} value={newShift.endTime.slice(0, 5)} onChange={(e) => setNewShift({ ...newShift, endTime: `${e.target.value}:00` })} />
          <button type="submit" className="btn btn-primary btn-sm">
            <Plus size={14} /> Add Shift
          </button>
        </form>
      </div>

      <Modal open={Boolean(editShift)} onClose={() => setEditShift(null)} title="Edit Shift">
        {editShift && (
          <form onSubmit={handleUpdate} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div className="form-group">
              <label className="form-label">Shift Name</label>
              <input className="form-input" required value={editShift.name} onChange={(e) => setEditShift({ ...editShift, name: e.target.value })} />
            </div>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Start Time</label>
                <input type="time" className="form-input" required value={editShift.start_time.slice(0, 5)} onChange={(e) => setEditShift({ ...editShift, start_time: `${e.target.value}:00` })} />
              </div>
              <div className="form-group">
                <label className="form-label">End Time</label>
                <input type="time" className="form-input" required value={editShift.end_time.slice(0, 5)} onChange={(e) => setEditShift({ ...editShift, end_time: `${e.target.value}:00` })} />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Grace Period (Minutes)</label>
              <input type="number" className="form-input" value={editShift.grace_period_minutes} onChange={(e) => setEditShift({ ...editShift, grace_period_minutes: Number(e.target.value) })} />
            </div>
            <button type="submit" className="btn btn-primary">Save Shift Changes</button>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteShift)}
        onClose={() => setDeleteShift(null)}
        onConfirm={handleDelete}
        loading={deleting}
        danger
        title="Delete Shift?"
        message={`Delete "${deleteShift?.name || ''}"?`}
        confirmLabel="Yes, Delete Shift"
      />
    </div>
  );
}

