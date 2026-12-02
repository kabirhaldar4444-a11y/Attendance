'use client';

import React, { useEffect, useState } from 'react';
import { Save, CalendarPlus, Trash2, Clock, Upload, Download, Edit3 } from 'lucide-react';
import { Skeleton } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { useToast } from '@/components/ui/ToastProvider';
import type { CompanySettings, Holiday, Shift } from '@/types/database';

export function SettingsManager() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingHolidays, setUploadingHolidays] = useState(false);

  const [newHoliday, setNewHoliday] = useState({ name: '', holidayDate: '', isOptional: false });
  const [newShift, setNewShift] = useState({ name: '', startTime: '09:00:00', endTime: '18:00:00', gracePeriodMinutes: 15 });
  const [editShift, setEditShift] = useState<Shift | null>(null);
  const [deleteShift, setDeleteShift] = useState<Shift | null>(null);
  const [deletingShift, setDeletingShift] = useState(false);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/settings', { cache: 'no-store' });
      const data = await res.json();
      setSettings(data.settings);
      setShifts(data.shifts ?? []);
      setHolidays(data.holidays ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const res = await fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Save failed', description: data.error, type: 'error' });
      return;
    }
    toast({ title: 'Rules Saved', description: 'Organization settings updated & cached.', type: 'success' });
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newHoliday),
    });
    if (res.ok) {
      toast({ title: 'Holiday Added', type: 'success' });
      setNewHoliday({ name: '', holidayDate: '', isOptional: false });
      loadSettings();
    }
  };

  const handleBulkHolidayUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingHolidays(true);
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<{
        name?: string;
        holiday?: string;
        date?: string | number;
        holidayDate?: string | number;
        isOptional?: boolean | string;
        description?: string;
      }>(sheet);

      const formatted = rows
        .map((r) => {
          const rawDate = r.holidayDate ?? r.date;
          let dateStr = '';
          if (typeof rawDate === 'number') {
            const d = XLSX.SSF.parse_date_code(rawDate);
            if (d) {
              dateStr = `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
            }
          } else if (rawDate) {
            const parsed = new Date(String(rawDate));
            if (!Number.isNaN(parsed.getTime())) {
              dateStr = parsed.toISOString().slice(0, 10);
            } else {
              dateStr = String(rawDate).trim().slice(0, 10);
            }
          }
          return {
            name: (r.name || r.holiday || '').trim(),
            holidayDate: dateStr,
            isOptional: String(r.isOptional).toLowerCase() === 'true' || r.isOptional === true,
            description: r.description || '',
          };
        })
        .filter((h) => h.name && /^\d{4}-\d{2}-\d{2}$/.test(h.holidayDate));

      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'bulk_holidays', holidays: formatted }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Upload failed', description: data.error, type: 'error' });
      } else {
        toast({
          title: 'Yearly Holidays Uploaded',
          description: `${data.inserted} holiday(s) imported into calendar.`,
          type: 'success',
        });
        loadSettings();
      }
    } finally {
      setUploadingHolidays(false);
      e.target.value = '';
    }
  };

  const downloadHolidaySample = async () => {
    const XLSX = await import('xlsx');
    const year = new Date().getFullYear();
    const sample = [
      { name: 'New Year Day', holidayDate: `${year}-01-01`, isOptional: false, description: 'Company Holiday' },
      { name: 'Republic Day', holidayDate: `${year}-01-26`, isOptional: false, description: 'National Holiday' },
      { name: 'Independence Day', holidayDate: `${year}-08-15`, isOptional: false, description: 'National Holiday' },
      { name: 'Christmas Day', holidayDate: `${year}-12-25`, isOptional: false, description: 'Year-End Holiday' },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Holidays');
    XLSX.writeFile(wb, `yearly_holidays_template_${year}.xlsx`);
  };

  const handleAddShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'shift', ...newShift }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast({ title: 'Create shift failed', description: data.error, type: 'error' });
      return;
    }
    toast({ title: 'Shift Created', type: 'success' });
    setNewShift({ name: '', startTime: '09:00:00', endTime: '18:00:00', gracePeriodMinutes: 15 });
    loadSettings();
  };

  const handleUpdateShift = async (e: React.FormEvent) => {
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
      toast({ title: 'Update shift failed', description: data.error, type: 'error' });
      return;
    }
    toast({ title: 'Shift Updated', type: 'success' });
    setEditShift(null);
    loadSettings();
  };

  const handleDeleteShift = async () => {
    if (!deleteShift) return;
    setDeletingShift(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'delete_shift', id: deleteShift.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'Delete shift failed', description: data.error, type: 'error' });
        return;
      }
      toast({ title: 'Shift Deleted', type: 'success' });
      setDeleteShift(null);
      loadSettings();
    } finally {
      setDeletingShift(false);
    }
  };

  if (loading) {
    return <Skeleton height={340} />;
  }

  if (!settings) {
    return (
      <div className="glass-card">
        <h2 style={{ margin: '0 0 0.5rem', fontSize: '1.2rem', fontWeight: 800 }}>
          Supabase Database Not Connected Yet
        </h2>
        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
          Add your Supabase URL, keys, and Redis URL in <code>.env.local</code> and run <code>supabase/master_schema.sql</code> in Supabase SQL Editor to manage organization settings, shifts, and yearly holiday uploads.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.4rem', fontWeight: 800 }}>Attendance Rules, Holidays & Breaks</h1>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
          Every Sunday is a default weekly holiday. Upload your yearly holiday calendar & configure 1-hour flexible breaks.
        </p>
      </div>

      <form onSubmit={handleSaveRules} className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Working Hours, Breaks & Policies</h3>
        <div className="grid-3">
          <div className="form-group">
            <label className="form-label">Office Start Time</label>
            <input type="time" className="form-input" value={settings.office_start_time.slice(0, 5)} onChange={(e) => setSettings({ ...settings, office_start_time: `${e.target.value}:00` })} />
          </div>
          <div className="form-group">
            <label className="form-label">Office End Time</label>
            <input type="time" className="form-input" value={settings.office_end_time.slice(0, 5)} onChange={(e) => setSettings({ ...settings, office_end_time: `${e.target.value}:00` })} />
          </div>
          <div className="form-group">
            <label className="form-label">Grace Period (Minutes)</label>
            <input type="number" className="form-input" value={settings.grace_period_minutes} onChange={(e) => setSettings({ ...settings, grace_period_minutes: Number(e.target.value) })} />
          </div>
          <div className="form-group">
            <label className="form-label">Daily Break Allowance (Minutes)</label>
            <input type="number" className="form-input" value={settings.max_break_minutes ?? 60} onChange={(e) => setSettings({ ...settings, max_break_minutes: Number(e.target.value) })} />
          </div>
          <div className="form-group">
            <label className="form-label">Half-Day Hours</label>
            <input type="number" step="0.5" className="form-input" value={settings.half_day_hours} onChange={(e) => setSettings({ ...settings, half_day_hours: Number(e.target.value) })} />
          </div>
          <div className="form-group">
            <label className="form-label">Full-Day Hours</label>
            <input type="number" step="0.5" className="form-input" value={settings.full_day_hours} onChange={(e) => setSettings({ ...settings, full_day_hours: Number(e.target.value) })} />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.25rem' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem' }}>
            <input type="checkbox" checked={settings.overtime_enabled} onChange={(e) => setSettings({ ...settings, overtime_enabled: e.target.checked })} />
            Enable Overtime Calculations
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem' }}>
            <input type="checkbox" checked={settings.allow_self_checkin} onChange={(e) => setSettings({ ...settings, allow_self_checkin: e.target.checked })} />
            Allow Employee Self Check-In/Out
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem' }}>
            <input type="checkbox" checked={settings.admin_can_approve_leave} onChange={(e) => setSettings({ ...settings, admin_can_approve_leave: e.target.checked })} />
            Allow Authorized Admins to Approve Leaves
          </label>
        </div>

        <div>
          <button type="submit" className="btn btn-primary">
            <Save size={16} /> Save Organization Settings
          </button>
        </div>
      </form>

      <div className="grid-2">
        <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <Clock size={16} /> Shifts
          </h3>
          {shifts.map((s) => (
            <div key={s.id} className="glass-panel" style={{ padding: '0.65rem 0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <div>
                <strong>{s.name}</strong> {s.is_default && <span className="badge badge-info">Default</span>}
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)} (Grace {s.grace_period_minutes}m)
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditShift(s)}
                  title="Edit Shift"
                >
                  <Edit3 size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setDeleteShift(s)}
                  title="Delete Shift"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
          <form onSubmit={handleAddShift} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.4rem' }}>
            <input className="form-input" style={{ flex: 2 }} placeholder="Shift name" required value={newShift.name} onChange={(e) => setNewShift({ ...newShift, name: e.target.value })} />
            <input type="time" className="form-input" style={{ flex: 1 }} value={newShift.startTime.slice(0, 5)} onChange={(e) => setNewShift({ ...newShift, startTime: `${e.target.value}:00` })} />
            <input type="time" className="form-input" style={{ flex: 1 }} value={newShift.endTime.slice(0, 5)} onChange={(e) => setNewShift({ ...newShift, endTime: `${e.target.value}:00` })} />
            <button type="submit" className="btn btn-secondary btn-sm">Add Shift</button>
          </form>
        </div>

        <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <CalendarPlus size={16} /> Yearly Holiday List (Sundays Included)
            </h3>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={downloadHolidaySample}>
                <Download size={13} /> Sample XLSX
              </button>
              <label className="btn btn-aqua btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={13} /> {uploadingHolidays ? 'Uploading...' : 'Upload Year CSV/XLSX'}
                <input type="file" accept=".csv,.xlsx,.xls" hidden onChange={handleBulkHolidayUpload} disabled={uploadingHolidays} />
              </label>
            </div>
          </div>

          <div style={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {holidays.map((h) => (
              <div key={h.id} className="glass-panel" style={{ padding: '0.65rem 0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong>{h.name}</strong>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{h.holiday_date}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={async () => {
                    await fetch('/api/settings', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ kind: 'delete_holiday', id: h.id }),
                    });
                    loadSettings();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddHoliday} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.4rem' }}>
            <input className="form-input" style={{ flex: 2 }} placeholder="Holiday name" required value={newHoliday.name} onChange={(e) => setNewHoliday({ ...newHoliday, name: e.target.value })} />
            <input type="date" className="form-input" style={{ flex: 1 }} required value={newHoliday.holidayDate} onChange={(e) => setNewHoliday({ ...newHoliday, holidayDate: e.target.value })} />
            <button type="submit" className="btn btn-secondary btn-sm">Add Holiday</button>
          </form>
        </div>
      </div>

      {/* Edit Shift Modal */}
      <Modal open={Boolean(editShift)} onClose={() => setEditShift(null)} title="Edit Shift">
        {editShift && (
          <form onSubmit={handleUpdateShift} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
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
            <div className="grid-3">
              <div className="form-group">
                <label className="form-label">Grace (min)</label>
                <input type="number" className="form-input" value={editShift.grace_period_minutes} onChange={(e) => setEditShift({ ...editShift, grace_period_minutes: Number(e.target.value) })} />
              </div>
              <div className="form-group">
                <label className="form-label">Half Day (min)</label>
                <input type="number" className="form-input" value={editShift.half_day_minutes} onChange={(e) => setEditShift({ ...editShift, half_day_minutes: Number(e.target.value) })} />
              </div>
              <div className="form-group">
                <label className="form-label">Full Day (min)</label>
                <input type="number" className="form-input" value={editShift.full_day_minutes} onChange={(e) => setEditShift({ ...editShift, full_day_minutes: Number(e.target.value) })} />
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem' }}>
              <input type="checkbox" checked={editShift.is_default} onChange={(e) => setEditShift({ ...editShift, is_default: e.target.checked })} />
              Default Shift
            </label>
            <button type="submit" className="btn btn-primary">Save Shift Changes</button>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteShift)}
        onClose={() => setDeleteShift(null)}
        onConfirm={handleDeleteShift}
        loading={deletingShift}
        danger
        title="Delete Shift?"
        message={`Delete "${deleteShift?.name || ''}"? Employees assigned to it will have shift cleared until reassigned.`}
        confirmLabel="Yes, Delete Shift"
      />
    </div>
  );
}
