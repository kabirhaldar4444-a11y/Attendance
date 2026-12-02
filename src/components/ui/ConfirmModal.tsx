'use client';

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';

interface ConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  loading = false,
}: ConfirmModalProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth={440}>
      <div style={{ display: 'flex', gap: '0.9rem', alignItems: 'flex-start', marginBottom: '1.25rem' }}>
        <div
          style={{
            padding: '0.6rem',
            borderRadius: 12,
            background: danger ? 'var(--danger-bg)' : 'var(--warning-bg)',
            color: danger ? 'var(--danger)' : 'var(--warning)',
          }}
        >
          <AlertTriangle size={22} />
        </div>
        <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-secondary)' }}>{message}</p>
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.65rem' }}>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>
          Cancel
        </button>
        <button
          type="button"
          className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
          onClick={onConfirm}
          disabled={loading}
        >
          {loading ? 'Processing...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

