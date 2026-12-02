'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText } from 'lucide-react';

export function TaskAssignedHoverCell({
  taskText,
  title = 'Task Assigned Details',
}: {
  taskText?: string | null;
  title?: string;
}) {
  const clean = (taskText || '').trim();
  const [coords, setCoords] = useState<{
    top: number;
    left?: number;
    right?: number;
    openUp: boolean;
    maxHeight: number;
  } | null>(null);
  const [mounted, setMounted] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  if (!clean) {
    return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  }

  const lineCount = clean.split(/\r?\n/).filter((l) => l.trim().length > 0).length;

  const cancelClose = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = setTimeout(() => {
      setCoords(null);
    }, 110);
  };

  const openPopover = (el: HTMLElement) => {
    cancelClose();
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popoverWidth = Math.min(460, vw - 24);

    const spaceBelow = vh - rect.bottom - 14;
    const spaceAbove = rect.top - 14;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(340, Math.max(140, openUp ? spaceAbove : spaceBelow));

    // Align cleanly below the badge without overflowing right viewport edge
    const preferRightAlign = rect.left + popoverWidth > vw - 16;
    const top = openUp ? rect.top - 8 : rect.bottom + 8;

    setCoords(
      preferRightAlign
        ? { top, right: Math.max(12, vw - rect.right), openUp, maxHeight }
        : { top, left: Math.max(12, rect.left), openUp, maxHeight }
    );
  };

  return (
    <div
      style={{ display: 'inline-block' }}
      onMouseEnter={(e) => openPopover(e.currentTarget)}
      onMouseLeave={scheduleClose}
    >
      <button
        type="button"
        className="badge badge-info"
        onClick={(e) => {
          e.stopPropagation();
          if (coords) {
            setCoords(null);
          } else {
            openPopover(e.currentTarget);
          }
        }}
        style={{
          cursor: 'pointer',
          border: '1px solid var(--glass-border-strong)',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
        }}
      >
        <FileText size={12} />
        <span>Hover Task ({lineCount} {lineCount === 1 ? 'line' : 'lines'})</span>
      </button>

      {mounted &&
        coords &&
        createPortal(
          <div
            className="glass-panel"
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              right: coords.right,
              transform: coords.openUp ? 'translateY(-100%)' : 'none',
              width: 'min(460px, calc(100vw - 24px))',
              maxHeight: coords.maxHeight,
              overflowY: 'auto',
              zIndex: 9999,
              padding: '0.9rem 1rem',
              background: 'var(--glass-bg-elevated)',
              border: '1px solid var(--glass-border-strong)',
              boxShadow: 'var(--shadow-lg)',
              backdropFilter: 'blur(22px)',
              textAlign: 'left',
            }}
          >
            <div
              style={{
                fontSize: '0.74rem',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--accent-primary)',
                marginBottom: '0.45rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              <FileText size={13} /> {title}
            </div>
            <div
              style={{
                fontSize: '0.82rem',
                lineHeight: 1.55,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                color: 'var(--text-primary)',
              }}
            >
              {clean}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
