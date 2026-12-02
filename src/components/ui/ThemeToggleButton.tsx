'use client';

import React, { useId } from 'react';
import { useTheme } from './ThemeProvider';

export function ThemeToggleButton({ compact = false }: { compact?: boolean }) {
  const { theme, mounted, toggleTheme } = useTheme();
  const isDark = mounted ? theme === 'dark' : false;
  const inputId = useId();

  return (
    <div
      className={`tactile-switch-wrap ${compact ? 'compact' : ''}`}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
    >
      <input
        type="checkbox"
        id={inputId}
        className="tactile-switch-input"
        checked={isDark}
        onChange={toggleTheme}
        aria-label="Toggle dark and light mode"
      />
      <label htmlFor={inputId} className="tactile-switch-label" />
    </div>
  );
}
