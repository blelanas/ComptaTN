import clsx from 'clsx';
import { Moon, Sun } from 'lucide-react';
import { useCallback, useEffect, useSyncExternalStore } from 'react';

/**
 * Light / dark theme.
 * - The choice is saved in localStorage ('raqib-theme'); with no choice saved,
 *   the system setting is followed (and followed live if it changes).
 * - index.html applies the class before the first paint; this module keeps it
 *   in sync afterwards.
 */
export type Theme = 'light' | 'dark';

const KEY = 'raqib-theme';
const listeners = new Set<() => void>();
const media = () => (typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined);

function saved(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

function current(): Theme {
  return saved() ?? (media()?.matches ? 'dark' : 'light');
}

function apply() {
  const theme = current();
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const m = media();
  const onSystem = () => saved() === null && apply();
  m?.addEventListener?.('change', onSystem);
  return () => {
    listeners.delete(listener);
    m?.removeEventListener?.('change', onSystem);
  };
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, current, () => 'light' as Theme);
  useEffect(() => {
    document.documentElement.style.colorScheme = theme;
  }, [theme]);
  const setTheme = useCallback((next: Theme) => {
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* storage blocked: the change still applies for this visit */
    }
    const root = document.documentElement;
    // Briefly turn transitions off so every colour flips at once.
    root.classList.add('theme-switching');
    root.classList.toggle('dark', next === 'dark');
    apply();
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  }, []);
  return { theme, setTheme, toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}

/** Sun / moon button that switches between light and dark mode. */
export function ThemeToggle({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Passer en mode clair' : 'Passer en mode sombre';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={clsx(
        'relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-[10px] transition-colors',
        onDark ? 'text-white/85 hover:bg-white/10 hover:text-white' : 'border border-line-strong bg-surface text-ink-soft hover:bg-paper',
        className,
      )}
    >
      <Sun
        className={clsx(
          'absolute size-[18px] transition-all duration-500',
          !onDark && 'text-accent-600',
          dark ? 'rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100',
        )}
      />
      <Moon
        className={clsx(
          'absolute size-[18px] transition-all duration-500',
          dark ? 'rotate-0 scale-100 opacity-100 text-accent-400' : '-rotate-90 scale-0 opacity-0',
        )}
      />
    </button>
  );
}
