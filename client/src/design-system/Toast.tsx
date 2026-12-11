import { Toaster } from 'sonner';
import { useTheme } from '../lib/theme';

export { toast } from 'sonner';
export function Toasts() {
  const theme = useTheme((s) => s.theme);
  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      toastOptions={{
        style: {
          background: 'var(--surface)',
          color: 'var(--ink)',
          border: '1px solid var(--line)',
          borderRadius: 12,
          fontFamily: 'var(--font-sans)',
        },
      }}
    />
  );
}
