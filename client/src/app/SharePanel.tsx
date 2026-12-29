import { SHARE_ROLES, type ShareLinkDTO, type ShareRole } from '@atelier/shared';
import { useState } from 'react';
import { api } from '../api/client';
import { useQuery } from '../api/useQuery';
import { Button } from '../design-system/Button';
import { inputClass } from '../design-system/Field';
import { Skeleton } from '../design-system/Skeleton';
import { toast } from '../design-system/Toast';

const label = (r: string) => r.charAt(0).toUpperCase() + r.slice(1);
const EXPIRY = [
  { value: '', text: 'Never expires' },
  { value: '1', text: 'Expires in 1 day' },
  { value: '7', text: 'Expires in 7 days' },
  { value: '30', text: 'Expires in 30 days' },
];
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const linkFor = (token: string) => `${location.origin}/s/${token}`;

/** Owners create and revoke share links for one document. */
export function SharePanel({ documentId }: { documentId: string }) {
  const base = `/documents/${documentId}/share-links`;
  const { data, error, reload } = useQuery<{ links: ShareLinkDTO[] }>(base);
  const [role, setRole] = useState<ShareRole>('viewer');
  const [expiry, setExpiry] = useState('');
  const [fresh, setFresh] = useState<{ id: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const res = await api<{ link: ShareLinkDTO; token: string }>(base, {
        method: 'POST',
        body: { role, expiresInDays: expiry ? Number(expiry) : null },
      });
      const url = linkFor(res.token);
      setFresh({ id: res.link.id, url });
      await copy(url);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function revoke(id: string) {
    try {
      await api(`${base}/${id}`, { method: 'DELETE' });
      if (fresh?.id === id) setFresh(null);
      toast.success('Link revoked. Anyone who joined with it has lost access.');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5">
      <div>
        <h2 className="font-display text-xl">Share this document</h2>
        <p className="mt-1 text-sm text-muted">
          People with the link can open this document only, not the rest of the workspace.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <select
          aria-label="Link role"
          value={role}
          onChange={(e) => setRole(e.target.value as ShareRole)}
          className={inputClass}
        >
          {SHARE_ROLES.map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
        </select>
        <select
          aria-label="Link expiry"
          value={expiry}
          onChange={(e) => setExpiry(e.target.value)}
          className={inputClass}
        >
          {EXPIRY.map((x) => (
            <option key={x.value} value={x.value}>
              {x.text}
            </option>
          ))}
        </select>
      </div>
      <Button disabled={busy} onClick={() => void create()}>
        {busy ? 'Creating…' : 'Create link'}
      </Button>
      {fresh && (
        <div className="grid gap-2 rounded-control border border-line p-3">
          <p className="text-sm">
            Copied. For safety we only keep a fingerprint of the link, so copy it now.
          </p>
          <div className="flex gap-2">
            <input
              readOnly
              aria-label="Share link"
              value={fresh.url}
              onFocus={(e) => e.currentTarget.select()}
              className={`${inputClass} min-h-9 font-mono text-xs`}
            />
            <Button variant="secondary" size="sm" onClick={() => void copy(fresh.url)}>
              Copy
            </Button>
          </div>
        </div>
      )}
      <div className="border-t border-line pt-4">
        <h3 className="font-mono text-xs text-muted">Active links</h3>
        {error && <p className="mt-2 text-sm text-danger">{error.message}</p>}
        {!data && !error && <Skeleton className="mt-2 h-10" />}
        {data?.links.length === 0 && <p className="mt-2 text-sm text-muted">No links yet.</p>}
        <ul className="mt-2 grid gap-2">
          {data?.links.map((l) => (
            <li key={l.id} className="flex items-center gap-3 text-sm">
              <div className="min-w-0 flex-1">
                <p>{label(l.role)} link</p>
                <p className="text-muted">
                  {l.expiresAt ? `Until ${when.format(new Date(l.expiresAt))}` : 'No expiry'} ·{' '}
                  {l.joined} joined
                </p>
              </div>
              <Button variant="danger" size="sm" onClick={() => void revoke(l.id)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Clipboard can be blocked; the link stays visible to copy by hand.
  }
}
