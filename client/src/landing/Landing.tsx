import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { buttonClass } from '../design-system/Button';
import { ThemeToggle } from '../design-system/ThemeToggle';
import { LiveDemo } from './LiveDemo';

/** Slides text up as it scrolls into view. No fade: half-faded text is too faint to read. */
function Reveal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'start 0.65'] });
  const calm = useReducedMotion();
  const y = useTransform(scrollYProgress, [0, 1], [calm ? 0 : 56, 0]);
  return (
    <motion.div ref={ref} style={{ y }}>
      {children}
    </motion.div>
  );
}

const sections = [
  {
    title: 'One room for the whole team',
    text: 'Gather documents into workspaces, and bring in the people who belong there.',
  },
  {
    title: 'Everyone knows their part',
    text: 'Owners run the room, editors write, commenters and viewers read. The server checks every request.',
  },
  {
    title: 'Nothing in the way',
    text: 'A wide margin, a good typeface, and a command palette one keystroke away.',
  },
];

export function Landing() {
  return (
    <div className="overflow-x-clip">
      <header className="mx-auto flex max-w-6xl items-center justify-between p-6">
        <span className="font-display text-xl tracking-tight">Atelier</span>
        <nav className="flex items-center gap-2" aria-label="Account">
          <ThemeToggle />
          <Link to="/login" className={buttonClass('ghost', 'sm')}>
            Log in
          </Link>
        </nav>
      </header>
      <main className="px-6">
        <section className="relative mx-auto max-w-4xl pt-16 pb-24 text-center sm:pt-24">
          <div
            aria-hidden
            className="glow absolute top-0 left-1/2 -z-10 size-[60rem] max-w-[150vw] -translate-x-1/2"
          />
          <h1 className="font-display text-5xl leading-[1.05] tracking-tight text-balance sm:text-7xl">
            Write in good company.
          </h1>
          <p className="mx-auto mt-6 max-w-md text-lg text-muted">
            Atelier is a calm workspace for documents you make with other people.
          </p>
          <Link to="/signup" className={`${buttonClass()} mt-10`}>
            Start writing
          </Link>
          <div className="mt-20">
            <LiveDemo />
          </div>
        </section>
        <div className="mx-auto grid max-w-3xl gap-32 py-24 sm:gap-48 sm:py-40">
          {sections.map((s) => (
            <section key={s.title}>
              <Reveal>
                <h2 className="font-display text-4xl tracking-tight text-balance sm:text-5xl">
                  {s.title}
                </h2>
                <p className="mt-5 max-w-lg text-lg text-muted">{s.text}</p>
              </Reveal>
            </section>
          ))}
        </div>
      </main>
      <footer className="mx-auto max-w-6xl border-t border-line p-6 text-sm text-muted">
        Atelier, a place to write together.
      </footer>
    </div>
  );
}
