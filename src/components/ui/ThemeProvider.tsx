'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

type Theme = 'dark' | 'light';

interface ThemeContextValue {
  theme: Theme;
  mounted: boolean;
  toggleTheme: () => void;
  setThemeValue: (next: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  mounted: false,
  toggleTheme: () => {},
  setThemeValue: () => {},
});

const STORAGE_KEY = 'pulseattend_theme';

function applyDomTheme(next: Theme) {
  document.documentElement.setAttribute('data-theme', next);
  document.documentElement.style.colorScheme = next;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const domAttr = document.documentElement.getAttribute('data-theme');
    const saved = window.localStorage.getItem(STORAGE_KEY) as Theme | null;
    const resolved: Theme =
      saved === 'dark' || saved === 'light'
        ? saved
        : domAttr === 'dark'
        ? 'dark'
        : 'light';

    setTheme(resolved);
    applyDomTheme(resolved);
    setMounted(true);

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && (e.newValue === 'dark' || e.newValue === 'light')) {
        setTheme(e.newValue);
        applyDomTheme(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setThemeValue = useCallback((next: Theme) => {
    setTheme(next);
    window.localStorage.setItem(STORAGE_KEY, next);
    applyDomTheme(next);
  }, []);

  const toggleTheme = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setThemeValue(next);
  }, [theme, setThemeValue]);

  return (
    <ThemeContext.Provider value={{ theme, mounted, toggleTheme, setThemeValue }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
