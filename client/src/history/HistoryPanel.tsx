import type { VersionDTO } from '@atelier/shared';
import { useState } from 'react';
import { api } from '../api/client';
import { useQuery } from '../api/useQuery';
import { Avatar } from '../design-system/Avatar';
import { Button } from '../design-system/Button';
import { inputClass } from '../design-system/Field';
import { Skeleton } from '../design-system/Skeleton';
import { toast } from '../design-system/Toast';

const at = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

export const versionTitle = (v: VersionDTO) => v.label || at.format(new Date(v.createdAt));

const names = (people: { name: string }[]) =>
  people.length === 0
    ? 'No edits'
    : people.length <= 2
      ? people.map((p) => p.name).join(' and ')
      : `${people[0]?.name}, ${people[1]?.name} and ${people.length - 2} more`;

function kindText(v: VersionDTO) {
  if (v.kind === 'manual') return `Saved by ${v.createdBy?.name ?? 'someone'}`;
  if (v.kind === 'restore') return `Before a restore by ${v.createdBy?.name ?? 'someone'}`;
  return 'Saved automatically';
}

interface Props {
  documentId: string;
  canSave: boolean;
  selected: VersionDTO | null;
  onSelect: (v: VersionDTO | null) => void;
  onClose: () => void;
  /** Bumped by the page after a restore, so the list shows the new restore point. */
  refreshKey: number;
}

/** The list of versions, a time-scrubber across them, and "Save version". */
export function HistoryPanel({
  documentId,
  canSave,
  selected,
  onSelect,
  onClose,
  refreshKey,
}: Props) {
  const { data, error, reload } = useQuery<{ versions: VersionDTO[] }>(
    `/documents/${documentId}/versions?k=${refreshKey}`,
  );
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  // Oldest on the left of the scrubber, newest on the right, like a timeline.
  const oldestFirst = data ? [...data.versions].reverse() : [];
  const index = selected ? oldestFirst.findIndex((v) => v.id === selected.id) : -1;

  async function save() {
    setBusy(true);
    try {
      await api(`/documents/${documentId}/versions`, {
        method: 'POST',
        body: label.trim() ? { label: label.trim() } : {},
      });
      setLabel('');
      toast.success('Version saved.');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside
      aria-labelledby="history-heading"
      className="fixed inset-y-0 right-0 z-30 flex w-full max-w-sm flex-col border-l border-line bg-surface/90 shadow-soft backdrop-blur-xl"
    >
      <div className="flex items-center justify-between px-6 pt-6">
        <h2 id="history-heading" className="font-display text-2xl tracking-tight">
          History
        </h2>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>

      {canSave && (
        <form
          className="mt-5 flex gap-2 px-6"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <input
            aria-label="Version name (optional)"
            placeholder="Name this version"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className={`${inputClass} h-9 text-sm`}
          />
          <Button type="submit" size="sm" disabled={busy} className="shrink-0 whitespace-nowrap">
            Save version
          </Button>
        </form>
      )}

      {oldestFirst.length > 1 && (
        <div className="mt-6 px-6">
          <input
            type="range"
            aria-label="Scrub through versions"
            min={0}
            max={oldestFirst.length - 1}
            step={1}
            value={index === -1 ? oldestFirst.length - 1 : index}
            aria-valuetext={
              index === -1
                ? 'Current version'
                : `${versionTitle(oldestFirst[index] as VersionDTO)}, ${names(
                    (oldestFirst[index] as VersionDTO).authors,
                  )}`
            }
            onChange={(e) => onSelect(oldestFirst[Number(e.target.value)] ?? null)}
            className="w-full accent-[var(--accent)]"
          />
          <div aria-hidden className="mt-1 flex justify-between font-mono text-[11px] text-muted">
            <span>{time.format(new Date((oldestFirst[0] as VersionDTO).createdAt))}</span>
            <span>{time.format(new Date((oldestFirst.at(-1) as VersionDTO).createdAt))}</span>
          </div>
        </div>
      )}

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-6">
        {error && <p className="px-3 text-sm text-danger">{error.message}</p>}
        {!data && !error && <Skeleton className="mx-3 h-24" />}
        {data && data.versions.length === 0 && (
          <p className="px-3 text-sm text-muted">
            No versions yet. One is saved automatically every 10 minutes while people write
            {canSave ? ', or save one now.' : '.'}
          </p>
        )}
        <ol aria-label="Versions, newest first" className="grid gap-1">
          {data?.versions.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                aria-pressed={selected?.id === v.id}
                onClick={() => onSelect(selected?.id === v.id ? null : v)}
                className={`w-full rounded-control px-3 py-2.5 text-left transition-colors hover:bg-ink/5 ${
                  selected?.id === v.id ? 'bg-ink/5 ring-1 ring-line' : ''
                }`}
              >
                <span className="block text-sm font-medium">{versionTitle(v)}</span>
                <span className="block text-xs text-muted">{kindText(v)}</span>
                <span className="mt-2 flex items-center gap-2">
                  <span className="flex -space-x-2">
                    {v.authors.slice(0, 3).map((a) => (
                      <Avatar key={a.id} id={a.id} name={a.name} />
                    ))}
                  </span>
                  <span className="text-xs text-muted">{names(v.authors)}</span>
                  <span aria-hidden className="ml-auto font-mono text-[11px] text-muted">
                    +{v.stats.added} −{v.stats.removed}
                  </span>
                  <span className="sr-only">
                    {v.stats.added} characters added, {v.stats.removed} removed
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
}
