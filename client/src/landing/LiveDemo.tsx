import { useInView, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Card } from '../design-system/Card';

const A =
  'The river is the first thing you hear. Long before the house comes into view, it is there, talking to itself.';
const B = 'Maybe open with the house instead, and let the reader find the river on their own.';
const B_START = 30; // the second writer joins a little later
const END = Math.max(A.length, B.length + B_START);

function Caret({ name, color }: { name: string; color: string }) {
  return (
    <span
      className="relative inline-block h-[1.1em] w-0.5 align-text-bottom"
      style={{ background: color }}
    >
      <span
        className="absolute bottom-full left-0 rounded-md rounded-bl-none px-1.5 py-0.5 font-sans text-xs leading-tight font-medium whitespace-nowrap text-[#16151a]"
        style={{ background: `color-mix(in srgb, ${color} 55%, white)` }}
      >
        {name}
      </span>
    </span>
  );
}

/** A scripted animation, not a real session. The page says so. */
export function LiveDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const visible = useInView(ref);
  const calm = useReducedMotion();
  const [tick, setTick] = useState(0);
  const done = tick >= END;

  useEffect(() => {
    if (!visible || calm || done) return; // no timers while off-screen or finished
    const timer = setInterval(() => setTick((t) => t + 1), 55);
    return () => clearInterval(timer);
  }, [visible, calm, done]);

  const n = calm ? END : tick;
  const typed = (text: string, count: number) => (
    <>
      {text.slice(0, Math.max(0, count))}
      <Caret
        name={text === A ? 'Mara' : 'Theo'}
        color={text === A ? 'var(--cursor-1)' : 'var(--cursor-2)'}
      />
      {/* The untyped text is invisible but takes up space, so the page never jumps. */}
      <span className="invisible">{text.slice(Math.max(0, count))}</span>
    </>
  );

  return (
    <figure ref={ref}>
      <Card
        role="img"
        aria-label="Two people, Mara and Theo, writing in the same document"
        className="px-6 py-10 text-left sm:px-14 sm:py-16"
      >
        <p className="font-mono text-xs text-muted">Field notes / Draft two</p>
        <p className="mt-4 font-serif text-3xl tracking-tight sm:text-4xl">
          The house by the river
        </p>
        <p className="mt-8 font-serif text-lg leading-loose sm:text-xl">{typed(A, n)}</p>
        <p className="mt-6 font-serif text-lg leading-loose sm:text-xl">{typed(B, n - B_START)}</p>
      </Card>
      <figcaption className="mt-4 text-center text-sm text-muted">
        A scripted preview of writing together.
      </figcaption>
    </figure>
  );
}
