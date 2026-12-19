import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { CollabStatus } from './useCollab';

type Phase = 'hidden' | 'offline' | 'merging';

/**
 * A calm strip that explains offline editing: you can keep writing, and nothing is lost.
 * Offline → "You're offline…". Back online with edits still to send → "Back online, merging…".
 * It goes away once everything has reached the server.
 */
export function OfflineBanner({
  status,
  saving,
  localCopy,
}: {
  status: CollabStatus;
  saving: boolean;
  localCopy: boolean;
}) {
  const calm = useReducedMotion();
  const wasOffline = useRef(false);
  const [phase, setPhase] = useState<Phase>('hidden');

  useEffect(() => {
    // Phase follows the connection, which lives outside React; this is the sync point.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (status === 'offline' || status === 'reconnecting') {
      wasOffline.current = true;
      setPhase('offline');
    } else if (status === 'connected' && wasOffline.current) {
      if (saving) setPhase('merging');
      else {
        wasOffline.current = false;
        setPhase('hidden');
      }
    } else if (status === 'denied') setPhase('hidden');
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [status, saving]);

  const text =
    phase === 'offline'
      ? localCopy
        ? "You're offline. Your edits are kept on this device and will merge when you're back."
        : "You're offline. Keep this tab open: your edits will merge when you're back."
      : 'Back online, merging your edits…';

  return (
    <div aria-live="polite" className="sticky top-3 z-20 h-0">
      <AnimatePresence>
        {phase !== 'hidden' && (
          <motion.p
            key={phase}
            data-phase={phase}
            initial={calm ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={calm ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto flex w-fit max-w-full items-center gap-2.5 rounded-full border border-line bg-surface/80 px-4 py-2 text-sm text-ink shadow-soft backdrop-blur-xl"
          >
            <span
              aria-hidden
              className={`size-1.5 shrink-0 rounded-full ${phase === 'offline' ? 'bg-muted' : 'bg-accent'}`}
            />
            {text}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
