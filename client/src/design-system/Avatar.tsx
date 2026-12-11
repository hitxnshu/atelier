/** The same person always gets the same colour. */
function colorFor(id: string) {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `var(--cursor-${(hash % 8) + 1})`;
}

export function Avatar({ id, name }: { id: string; name: string }) {
  // The tint is mixed with the theme's own ink and surface, so it is readable in both themes.
  const color = colorFor(id);
  return (
    <span
      aria-hidden
      className="inline-grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold text-ink"
      style={{ background: `color-mix(in srgb, ${color} 30%, var(--surface))` }}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
