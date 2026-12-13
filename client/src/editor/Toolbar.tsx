import { useEditorState, type Editor } from '@tiptap/react';
import type { ReactNode } from 'react';

interface Tool {
  label: string;
  keys: string;
  icon: ReactNode;
  active: (e: Editor) => boolean;
  run: (e: Editor) => void;
}
const text = (t: string, className = '') => <span className={className}>{t}</span>;
/** Small line icons: lists are drawn, not typed, so no stray characters reach screen readers. */
const icon = (paths: string) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    aria-hidden
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={paths} />
  </svg>
);

const tools: Tool[] = [
  ...([1, 2, 3] as const).map((level) => ({
    // The name starts with the visible text, so voice control ("click H1") works.
    label: `H${level} heading`,
    keys: `Ctrl Alt ${level}`,
    icon: text(`H${level}`, 'font-serif'),
    active: (e: Editor) => e.isActive('heading', { level }),
    run: (e: Editor) => e.chain().focus().toggleHeading({ level }).run(),
  })),
  {
    label: 'Bold',
    keys: 'Ctrl B',
    icon: text('B', 'font-bold'),
    active: (e) => e.isActive('bold'),
    run: (e) => e.chain().focus().toggleBold().run(),
  },
  {
    label: 'Italic',
    keys: 'Ctrl I',
    icon: text('I', 'font-serif italic'),
    active: (e) => e.isActive('italic'),
    run: (e) => e.chain().focus().toggleItalic().run(),
  },
  {
    label: 'Bulleted list',
    keys: 'Ctrl Shift 8',
    icon: icon('M7 4.5h8M7 9h8M7 13.5h8M3.2 4.5h.1M3.2 9h.1M3.2 13.5h.1'),
    active: (e) => e.isActive('bulletList'),
    run: (e) => e.chain().focus().toggleBulletList().run(),
  },
  {
    label: 'Numbered list',
    keys: 'Ctrl Shift 7',
    icon: icon(
      'M7 4.5h8M7 9h8M7 13.5h8M2.5 3.5l1-.5v3M2.3 8.2c.3-.4 1.7-.5 1.7.3 0 .6-1.7 1.4-1.7 2h1.8M2.4 12.4h1.5l-.8 1c.6 0 1 .3 1 .8s-.5.8-1 .8-.8-.2-.9-.4',
    ),
    active: (e) => e.isActive('orderedList'),
    run: (e) => e.chain().focus().toggleOrderedList().run(),
  },
  {
    label: 'Checklist',
    keys: 'Ctrl Shift 9',
    icon: icon(
      'M2.5 3h3.5v3.5H2.5zM9 4.75h6.5M2.5 11h3.5v3.5H2.5zM3.3 12.7l.9.9 1.5-1.8M9 12.75h6.5',
    ),
    active: (e) => e.isActive('taskList'),
    run: (e) => e.chain().focus().toggleTaskList().run(),
  },
];

export function Toolbar({ editor, className = '' }: { editor: Editor; className?: string }) {
  // Re-renders only when the active formatting changes, not on every keystroke.
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => tools.map((t) => t.active(e)),
  });
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className={`flex flex-wrap items-center gap-0.5 rounded-control border border-line bg-surface/75 p-1 shadow-soft backdrop-blur-xl ${className}`}
    >
      {tools.map((tool, i) => (
        <button
          key={tool.label}
          type="button"
          aria-label={tool.label}
          aria-pressed={active[i]}
          title={`${tool.label} (${tool.keys})`}
          // Keep the text selection: a normal click would move focus to the button first.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => tool.run(editor)}
          className="grid size-9 place-items-center rounded-[9px] text-sm text-muted transition-colors hover:bg-line hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper"
        >
          {tool.icon}
        </button>
      ))}
    </div>
  );
}
