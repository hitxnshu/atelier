import type { ShareInviteDTO } from '@atelier/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api/client';
import { useQuery } from '../api/useQuery';
import { Button, buttonClass } from '../design-system/Button';
import { Card } from '../design-system/Card';
import { EmptyState } from '../design-system/EmptyState';
import { Skeleton } from '../design-system/Skeleton';
import { toast } from '../design-system/Toast';

const article = (role: string) => (role === 'editor' ? 'an editor' : `a ${role}`);

/** Where a share link lands. Joining is a deliberate click (a POST), never a side effect of a visit. */
export default function JoinPage() {
  const { token = '' } = useParams();
  const { data, error } = useQuery<ShareInviteDTO>(`/share/${token}`);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  async function join() {
    setBusy(true);
    try {
      const { documentId } = await api<{ documentId: string }>(`/share/${token}/accept`, {
        method: 'POST',
      });
      await navigate(`/app/d/${documentId}`, { replace: true });
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  if (error)
    return (
      <main className="grid min-h-dvh place-items-center px-6">
        <EmptyState
          title="This link doesn't open anything"
          action={
            <Link to="/app" className={buttonClass()}>
              Go to your workspaces
            </Link>
          }
        >
          {error.message}. Ask the person who shared it for a new one.
        </EmptyState>
      </main>
    );

  return (
    <main className="relative grid min-h-dvh place-items-center px-6">
      <div aria-hidden className="glow absolute inset-0 -z-10" />
      <title>Join a document · Atelier</title>
      <Card className="w-full max-w-md p-8">
        {!data ? (
          <div className="grid gap-3" role="status" aria-label="Loading">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-11" />
          </div>
        ) : (
          <>
            <p className="font-mono text-xs text-muted">Shared with you</p>
            <h1 className="mt-3 font-display text-3xl tracking-tight wrap-anywhere">
              {data.documentTitle || 'Untitled'}
            </h1>
            <p className="mt-3 text-muted">
              {data.alreadyHasAccess
                ? 'You can already open this document.'
                : `You'll join as ${article(data.role)}, for this document only.`}
            </p>
            <Button className="mt-8 w-full" disabled={busy} onClick={() => void join()}>
              {busy ? 'Opening…' : data.alreadyHasAccess ? 'Open document' : 'Join document'}
            </Button>
          </>
        )}
      </Card>
    </main>
  );
}
