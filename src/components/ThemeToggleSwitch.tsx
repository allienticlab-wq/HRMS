import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface ThemeToggleSwitchProps {
  showLabel?: boolean;
  className?: string;
}

export const ThemeToggleSwitch: React.FC<ThemeToggleSwitchProps> = ({
  showLabel = false,
  className = '',
}) => {
  const { theme, toggleTheme } = useAuth();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={toggleTheme}
      className={`inline-flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] transition-colors cursor-pointer shrink-0 ${className}`}
    >
      {showLabel && (
        <span className="select-none whitespace-nowrap">
          {isDark ? 'Dark mode' : 'Light mode'}
        </span>
      )}
      <span
        aria-hidden="true"
        className="relative inline-flex h-6 w-11 items-center rounded-full border border-slate-300 dark:border-slate-700 bg-slate-200 dark:bg-slate-800 transition-colors duration-200"
      >
        <Sun className="w-3 h-3 text-amber-500 ml-1.5 shrink-0 transition-opacity duration-200 opacity-100 dark:opacity-40" />
        <Moon className="w-3 h-3 text-indigo-400 ml-auto mr-1.5 shrink-0 transition-opacity duration-200 opacity-40 dark:opacity-100" />
        <span
          className={`pointer-events-none absolute left-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white dark:bg-slate-950 shadow-xs ring-1 ring-slate-900/5 dark:ring-white/10 transition-transform duration-200 ${
            isDark ? 'translate-x-5' : 'translate-x-0'
          }`}
        >
          {isDark ? (
            <Moon className="w-3 h-3 text-indigo-400" />
          ) : (
            <Sun className="w-3 h-3 text-amber-500" />
          )}
        </span>
      </span>
    </button>
  );
};
