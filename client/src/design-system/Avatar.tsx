import { colorIndexFor } from '@atelier/shared';

/** A collaborator colour as a CSS value. The same person always gets the same one. */
export const presenceColor = (index: number) => `var(--cursor-${index})`;

interface Props {
  id: string;
  name: string;
  /** Draws a ring in the person's colour, used for people who are here right now. */
  live?: boolean;
}

export function Avatar({ id, name, live = false }: Props) {
  const color = presenceColor(colorIndexFor(id));
  // The tint is mixed with the theme's own surface, so the letter stays readable in both themes.
  return (
    <span
      aria-hidden
      className="inline-grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold text-ink"
      style={{
        background: `color-mix(in srgb, ${color} 30%, var(--surface))`,
        ...(live ? { boxShadow: `0 0 0 2px var(--surface), 0 0 0 4px ${color}` } : {}),
      }}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
