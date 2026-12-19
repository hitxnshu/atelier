import type { PersonDTO } from '@atelier/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../design-system/Button';
import { inputClass } from '../design-system/Field';

interface Props {
  label: string;
  placeholder: string;
  submitLabel: string;
  /** Everyone who can read the document, for the @ picker (yourself already left out). */
  people: PersonDTO[];
  /** Resolves true when the comment was saved, which clears the box. */
  onSubmit: (text: string, mentions: string[]) => Promise<boolean>;
  onCancel?: () => void;
  /** Put the caret in the box when it appears: the person just asked to write a comment. */
  focusOnMount?: boolean;
}

/** The "@ada" being typed just before the caret, if any. */
function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const match = /(^|\s)@([^\s@]{0,30})$/.exec(text.slice(0, caret));
  return match ? { start: caret - (match[2]?.length ?? 0) - 1, query: match[2] ?? '' } : null;
}

const matches = (person: PersonDTO, query: string) =>
  person.name
    .toLowerCase()
    .split(/\s+/)
    .some((word) => word.startsWith(query.toLowerCase()));

/**
 * A comment box with @-mention autocomplete: arrow keys move through the list, Enter or Tab
 * picks, Escape closes, and a live region says how many people match. Ctrl+Enter sends.
 *
 * Mentions are sent as user ids. The server keeps only people who can read the document, so this
 * list is a convenience, not a permission.
 */
export function Composer({
  label,
  placeholder,
  submitLabel,
  people,
  onSubmit,
  onCancel,
  focusOnMount,
}: Props) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<PersonDTO[]>([]);
  const [query, setQuery] = useState<{ start: number; query: string } | null>(null);
  const [option, setOption] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (focusOnMount) box.current?.focus();
  }, [focusOnMount]);

  const options = query ? people.filter((p) => matches(p, query.query)).slice(0, 6) : [];
  const open = options.length > 0;

  function track(value: string, caret: number) {
    setText(value);
    setQuery(mentionQuery(value, caret));
    setOption(0);
  }

  function pick(person: PersonDTO) {
    if (!query || !box.current) return;
    const caret = box.current.selectionStart;
    const insert = `@${person.name} `;
    const next = text.slice(0, query.start) + insert + text.slice(caret);
    setText(next);
    setPicked((list) => (list.some((p) => p.id === person.id) ? list : [...list, person]));
    setQuery(null);
    const at = query.start + insert.length;
    requestAnimationFrame(() => box.current?.setSelectionRange(at, at));
  }

  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    // Only people whose @name is still in the text: deleting the name removes the mention.
    const mentions = picked.filter((p) => text.includes(`@${p.name}`)).map((p) => p.id);
    const ok = await onSubmit(text.trim(), mentions);
    setBusy(false);
    if (!ok) return;
    setText('');
    setPicked([]);
  }

  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <div className="relative">
        <textarea
          ref={box}
          aria-label={label}
          placeholder={placeholder}
          rows={2}
          maxLength={2000}
          value={text}
          // A textbox with a suggestion list (a textarea may not take the combobox role).
          aria-autocomplete="list"
          aria-controls={`${id}-people`}
          aria-activedescendant={open ? `${id}-person-${option}` : undefined}
          onChange={(e) => track(e.target.value, e.target.selectionStart)}
          onSelect={(e) => setQuery(mentionQuery(text, e.currentTarget.selectionStart))}
          onKeyDown={(e) => {
            if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setOption((i) => (i + step + options.length) % options.length);
            } else if (open && (e.key === 'Enter' || e.key === 'Tab')) {
              e.preventDefault();
              const person = options[option];
              if (person) pick(person);
            } else if (open && e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation(); // close the list, not the panel
              setQuery(null);
            } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void send();
            }
          }}
          className={`${inputClass} field-sizing-content min-h-16 resize-none py-2 text-sm`}
        />
        <ul
          id={`${id}-people`}
          role="listbox"
          aria-label="People"
          hidden={!open}
          className="absolute inset-x-0 top-full z-10 mt-1 grid gap-0.5 rounded-control border border-line bg-surface p-1 shadow-soft"
        >
          {options.map((person, i) => (
            <li
              key={person.id}
              id={`${id}-person-${i}`}
              role="option"
              aria-selected={i === option}
              // mousedown, not click: keep the caret in the box.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(person);
              }}
              className={`cursor-pointer truncate rounded-control px-3 py-1.5 text-sm ${
                i === option ? 'bg-line' : ''
              }`}
            >
              {person.name}
            </li>
          ))}
        </ul>
      </div>
      <p aria-live="polite" className="sr-only">
        {open
          ? `${options.length} ${options.length === 1 ? 'person matches' : 'people match'}. Use the arrow keys, then Enter.`
          : ''}
      </p>
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={busy || !text.trim()}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
