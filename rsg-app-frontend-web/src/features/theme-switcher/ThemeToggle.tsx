import React, { useState, useEffect } from 'react';
import { Sun, Moon } from 'lucide-react';
import './theme-switcher.css';

const THEME_STORAGE_KEY = 'rsg_theme';

export type Theme = 'dark' | 'light';

export function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
    // First time: check computer setting
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
  } catch {
    // localStorage restricted or not available
  }
  return 'dark';
}

export function applyTheme(theme: Theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  if (document.body) {
    document.body.setAttribute('data-theme', theme);
  }
  document.documentElement.style.colorScheme = theme;
}

// Immediately apply theme on initial module evaluation to prevent white flash
applyTheme(getInitialTheme());

export const ThemeToggle: React.FC = () => {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const toggleTheme = () => {
    const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    applyTheme(nextTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // localStorage restricted
    }
  };

  const isDark = theme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="rsg-topbar-glass-btn rsg-theme-toggle-btn"
      aria-label={label}
      title={label}
    >
      <span className="rsg-theme-icon-stage" aria-hidden="true">
        <span className={`rsg-theme-icon rsg-theme-icon-sun${isDark ? ' is-active' : ''}`}>
          <Sun size={18} />
        </span>
        <span className={`rsg-theme-icon rsg-theme-icon-moon${!isDark ? ' is-active' : ''}`}>
          <Moon size={18} />
        </span>
      </span>
    </button>
  );
};
