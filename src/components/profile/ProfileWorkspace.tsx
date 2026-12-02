'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Save,
  KeyRound,
  UserCircle,
  Eye,
  EyeOff,
  Building2,
  Phone,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Skeleton } from '@/components/ui/EmptyState';
import { useToast } from '@/components/ui/ToastProvider';

interface LoadedProfileData {
  profile: {
    id: string;
    email: string;
    full_name: string;
    phone?: string | null;
    role: string;
    onboarding_status?: string;
    address?: string | null;
    emergency_contact?: string | null;
    bio?: string | null;
    date_of_birth?: string | null;
    last_login_at?: string | null;
  } | null;
  employee: {
    employee_code: string;
    designation: string;
    branch_location?: string | null;
    joining_date?: string | null;
    departments?: { name: string } | null;
    shifts?: { name: string; start_time?: string; end_time?: string } | null;
    manager?: { full_name: string; email?: string } | null;
  } | null;
}

export function ProfileWorkspace() {
  const router = useRouter();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [data, setData] = useState<LoadedProfileData | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [bio, setBio] = useState('');
  const [branchLocation, setBranchLocation] = useState('');
  const [designation, setDesignation] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadProfile = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/profile', { cache: 'no-store' });
      const json: LoadedProfileData = await res.json();
      setData(json);

      const empProfRaw = (json.employee as { profiles?: unknown } | null)?.profiles;
      const empProf = Array.isArray(empProfRaw) ? empProfRaw[0] : empProfRaw;
      const p = json.profile || (empProf as LoadedProfileData['profile']) || null;

      setFullName(p?.full_name || '');
      setPhone(p?.phone || '');
      setAddress(p?.address || '');
      setEmergencyContact(p?.emergency_contact || '');
      setDateOfBirth(p?.date_of_birth ? String(p.date_of_birth).slice(0, 10) : '');
      setBio(p?.bio || '');
      setBranchLocation(json.employee?.branch_location || '');
      setDesignation(json.employee?.designation || '');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setSavingProfile(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phone,
          address,
          emergencyContact,
          dateOfBirth,
          bio,
          branchLocation,
          designation,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        const text = json.error || 'Could not update profile details.';
        setProfileMsg({ type: 'error', text });
        toast({ title: 'Update failed', description: text, type: 'error' });
        return;
      }
      const successText = json.message || 'Your personal details have been saved.';
      setProfileMsg({ type: 'success', text: successText });
      toast({
        title: 'Profile Updated',
        description: successText,
        type: json.extendedSkipped ? 'warning' : 'success',
      });
      router.refresh();
      loadProfile();
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    if (newPassword.length < 6) {
      const msg = 'Use at least 6 characters.';
      setPasswordMsg({ type: 'error', text: msg });
      toast({ title: 'Password too short', description: msg, type: 'error' });
      return;
    }
    if (newPassword !== confirmPassword) {
      const msg = 'New password and confirmation do not match.';
      setPasswordMsg({ type: 'error', text: msg });
      toast({ title: 'Mismatch', description: msg, type: 'error' });
      return;
    }

    setSavingPassword(true);
    try {
      const res = await fetch('/api/profile/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const json = await res.json();
      if (!res.ok) {
        const msg = json.error || 'Could not update password.';
        setPasswordMsg({ type: 'error', text: msg });
        toast({ title: 'Password update failed', description: msg, type: 'error' });
        return;
      }
      const okMsg = json.message || 'Your password has been updated successfully.';
      setPasswordMsg({ type: 'success', text: okMsg });
      toast({
        title: 'Password Updated',
        description: okMsg,
        type: 'success',
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <Skeleton height={130} />
        <Skeleton height={340} />
      </div>
    );
  }

  const profile = data?.profile;
  const employee = data?.employee;
  const role = profile?.role || 'employee';
  const canEditOrgMeta = role === 'superadmin' || role === 'admin';
  const initials = (fullName || profile?.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase() || '')
    .join('');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: 960 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 800 }}>My Profile & Security</h1>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
          Manage your profile details, organization information, and login password
        </p>
      </div>

      {/* Identity Overview Card */}
      <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: 18,
                background: 'var(--accent-primary)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '1.2rem',
                boxShadow: 'var(--shadow-md)',
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '1.15rem', fontWeight: 800 }}>{fullName || profile?.email}</span>
                <StatusBadge value={role} />
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                {profile?.email}
              </div>
            </div>
          </div>

          {employee?.employee_code && (
            <span className="badge badge-info" style={{ fontSize: '0.8rem' }}>
              ID: {employee.employee_code}
            </span>
          )}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: '0.85rem',
            paddingTop: '0.75rem',
            borderTop: '1px solid var(--glass-border)',
          }}
        >
          <div>
            <div className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Building2 size={12} /> Department
            </div>
            <strong>{employee?.departments?.name || 'Organization Wide'}</strong>
          </div>
          <div>
            <div className="form-label">Designation</div>
            <strong>{employee?.designation || (role === 'superadmin' ? 'Super Administrator' : '—')}</strong>
          </div>
          <div>
            <div className="form-label">Assigned Shift</div>
            <strong>{employee?.shifts?.name || 'Standard Hours'}</strong>
          </div>
          <div>
            <div className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <MapPin size={12} /> Branch
            </div>
            <strong>{employee?.branch_location || 'Headquarters'}</strong>
          </div>
          <div>
            <div className="form-label">Reporting Manager</div>
            <strong>{employee?.manager?.full_name || 'Not assigned'}</strong>
          </div>
          <div>
            <div className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Phone size={12} /> Phone
            </div>
            <strong>{phone || 'Not provided'}</strong>
          </div>
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        {/* Personal Profile Details Form */}
        <form onSubmit={handleSaveProfile} className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <UserCircle size={18} />
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>Personal Profile Details</h2>
          </div>

          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <input
                className="form-input"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Phone Number</label>
              <input
                className="form-input"
                placeholder="+91 98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">Date of Birth</label>
              <input
                type="date"
                className="form-input"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Emergency Contact</label>
              <input
                className="form-input"
                placeholder="Contact Name & Phone"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
              />
            </div>
          </div>

          {canEditOrgMeta && employee && (
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Designation</label>
                <input
                  className="form-input"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Branch Location</label>
                <input
                  className="form-input"
                  value={branchLocation}
                  onChange={(e) => setBranchLocation(e.target.value)}
                />
              </div>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Residential Address</label>
            <input
              className="form-input"
              placeholder="City, State, Postal Address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Bio / Role Notes</label>
            <textarea
              className="form-textarea"
              rows={2}
              placeholder="Brief bio, skills, or contact preferences..."
              value={bio}
              onChange={(e) => setBio(e.target.value)}
            />
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={savingProfile}>
              <Save size={15} /> {savingProfile ? 'Saving Details...' : 'Save Profile Details'}
            </button>
          </div>
          {profileMsg && (
            <div
              style={{
                padding: '0.65rem 0.85rem',
                borderRadius: 10,
                fontSize: '0.84rem',
                fontWeight: 600,
                background: profileMsg.type === 'success' ? 'var(--success-bg)' : 'var(--danger-bg)',
                border: `1px solid ${profileMsg.type === 'success' ? 'var(--success)' : 'var(--danger)'}`,
                color: profileMsg.type === 'success' ? 'var(--success)' : 'var(--danger)',
              }}
            >
              {profileMsg.text}
            </div>
          )}
        </form>

        {/* Update Login Password Card */}
        <form id="password" onSubmit={handleUpdatePassword} className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ShieldCheck size={18} />
              <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>Update Password</h2>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowPasswords((v) => !v)}
              style={{ fontSize: '0.76rem' }}
            >
              {showPasswords ? <EyeOff size={14} /> : <Eye size={14} />}
              {showPasswords ? 'Hide' : 'Show'}
            </button>
          </div>

          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            Change your login password anytime after signing in. Other active sessions will be signed out for security.
          </p>

          <div className="form-group">
            <label className="form-label">Current Password</label>
            <input
              type={showPasswords ? 'text' : 'password'}
              className="form-input"
              required
              placeholder="Enter current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">New Password</label>
            <input
              type={showPasswords ? 'text' : 'password'}
              className="form-input"
              required
              minLength={6}
              placeholder="At least 6 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Confirm New Password</label>
            <input
              type={showPasswords ? 'text' : 'password'}
              className="form-input"
              required
              minLength={6}
              placeholder="Re-enter new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>

          <div>
            <button type="submit" className="btn btn-primary" disabled={savingPassword}>
              <KeyRound size={15} /> {savingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </div>
          {passwordMsg && (
            <div
              style={{
                padding: '0.65rem 0.85rem',
                borderRadius: 10,
                fontSize: '0.84rem',
                fontWeight: 600,
                background: passwordMsg.type === 'success' ? 'var(--success-bg)' : 'var(--danger-bg)',
                border: `1px solid ${passwordMsg.type === 'success' ? 'var(--success)' : 'var(--danger)'}`,
                color: passwordMsg.type === 'success' ? 'var(--success)' : 'var(--danger)',
              }}
            >
              {passwordMsg.text}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

