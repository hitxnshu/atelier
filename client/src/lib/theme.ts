import { flushSync } from 'react-dom';
import { create } from 'zustand';

type Theme = 'light' | 'dark';
const root = document.documentElement;

export const useTheme = create<{ theme: Theme; toggle: () => void }>((set, get) => {
  const apply = (theme: Theme) => {
    root.dataset.theme = theme;
    set({ theme });
  };
  // Follow the system until the user picks a theme themselves.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (!saved()) apply(e.matches ? 'dark' : 'light');
  });
  return {
    theme: root.dataset.theme === 'dark' ? 'dark' : 'light',
    toggle: () => {
      const next = get().theme === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('atelier-theme', next);
      } catch {
        // Storage can be blocked in private mode. The theme still changes for this visit.
      }
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (calm || !document.startViewTransition) apply(next);
      else document.startViewTransition(() => flushSync(() => apply(next)));
    },
  };
});

function saved() {
  try {
    return localStorage.getItem('atelier-theme');
  } catch {
    return null;
  }
}
