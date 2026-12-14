import type { PresenceUser } from '@atelier/shared';
import { AnimatePresence, motion } from 'motion/react';
import { Avatar } from '../design-system/Avatar';

const SHOWN = 4;

/** The people who have this document open right now, newest on top. */
export function Presence({ people }: { people: PresenceUser[] }) {
  if (!people.length) return null;
  const extra = people.length - SHOWN;
  const names = people.map((p) => p.name).join(', ');
  return (
    <div
      className="flex items-center"
      role="group"
      aria-label={`Also here: ${names}`}
      title={names}
    >
      <ul className="flex -space-x-2">
        <AnimatePresence initial={false}>
          {people.slice(0, SHOWN).map((p) => (
            <motion.li
              key={p.id}
              layout
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
            >
              <Avatar id={p.id} name={p.name} live />
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {extra > 0 && <span className="ml-2 font-mono text-xs text-muted">+{extra}</span>}
    </div>
  );
}
