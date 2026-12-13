import { AnimatePresence, motion } from 'motion/react';
import type { CollabStatus } from './useCollab';

const labels: Record<CollabStatus, string> = {
  connecting: 'Connecting…',
  connected: 'Saved',
  reconnecting: 'Reconnecting…',
  offline: 'Offline · edits will sync',
  denied: 'No access',
};
const dots: Record<CollabStatus, string> = {
  connecting: 'bg-muted animate-pulse',
  connected: 'bg-[var(--cursor-2)]',
  reconnecting: 'bg-[var(--cursor-5)] animate-pulse',
  offline: 'bg-[var(--cursor-5)]',
  denied: 'bg-danger',
};

export function StatusPill({ status, saving }: { status: CollabStatus; saving: boolean }) {
  const label = status === 'connected' && saving ? 'Saving…' : labels[status];
  return (
    <motion.div
      layout
      role="status"
      aria-live="polite"
      data-status={saving && status === 'connected' ? 'saving' : status}
      className="inline-flex items-center gap-2 overflow-hidden rounded-full border border-line bg-surface px-3 py-1.5 text-xs text-muted shadow-soft"
    >
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${dots[status]}`} />
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={label}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          className="whitespace-nowrap"
        >
          {label}
        </motion.span>
      </AnimatePresence>
    </motion.div>
  );
}
