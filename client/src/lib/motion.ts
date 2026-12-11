/** Motion presets: short springs, no bounce. MotionConfig handles reduced motion. */
export const spring = { type: 'spring', duration: 0.32, bounce: 0 } as const;
export const listStagger = { show: { transition: { staggerChildren: 0.04 } } };
export const listItem = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: spring },
};
