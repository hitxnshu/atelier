import { motion } from 'motion/react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { SharedDocumentDTO } from '@atelier/shared';
import { useAuth } from '../api/client';
import { useQuery } from '../api/useQuery';
import { useWorkspaces } from '../api/workspaces';
import { NewWorkspaceDialog } from '../app/NewWorkspaceDialog';
import { Button } from '../design-system/Button';
import { Card } from '../design-system/Card';
import { EmptyState } from '../design-system/EmptyState';
import { Skeleton } from '../design-system/Skeleton';
import { listItem, listStagger } from '../lib/motion';

export default function Home() {
  const { list, failed, load } = useWorkspaces();
  const name = useAuth((s) => s.user?.name.split(' ')[0]);
  const [creating, setCreating] = useState(false);
  const shared = useQuery<{ documents: SharedDocumentDTO[] }>('/documents/shared').data?.documents;
  const create = <Button onClick={() => setCreating(true)}>New workspace</Button>;

  return (
    <div className="mx-auto max-w-4xl">
      <title>Workspaces · Atelier</title>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-4xl tracking-tight">Hello, {name}.</h1>
        {!!list?.length && create}
      </div>
      {!list && !failed && (
        <div className="mt-10 grid gap-4 sm:grid-cols-2" role="status" aria-label="Loading">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      )}
      {failed && (
        <EmptyState
          title="We lost the thread"
          action={<Button onClick={() => void load()}>Try again</Button>}
        >
          Your workspaces could not be loaded.
        </EmptyState>
      )}
      {list?.length === 0 && (
        <EmptyState title="A clean, quiet room" action={create}>
          Workspaces hold your documents and the people you write with.
        </EmptyState>
      )}
      {!!list?.length && (
        <motion.ul
          variants={listStagger}
          initial="hidden"
          animate="show"
          className="mt-10 grid gap-4 sm:grid-cols-2"
        >
          {list.map((ws) => (
            <motion.li key={ws.id} variants={listItem} className="min-w-0">
              <Link to={`/app/w/${ws.id}`} className="block rounded-card">
                <Card className="p-6 transition hover:-translate-y-px hover:border-line-strong">
                  <p className="truncate font-display text-xl">{ws.name}</p>
                  <p className="mt-3 font-mono text-xs text-muted">
                    {ws.memberCount} {ws.memberCount === 1 ? 'member' : 'members'} · {ws.role}
                  </p>
                </Card>
              </Link>
            </motion.li>
          ))}
        </motion.ul>
      )}
      {!!shared?.length && (
        <section className="mt-16" aria-labelledby="shared-heading">
          <h2 id="shared-heading" className="font-mono text-xs text-muted">
            Shared with you
          </h2>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {shared.map((d) => (
              <li key={d.id}>
                <Link
                  to={`/app/d/${d.id}`}
                  className="flex items-baseline justify-between gap-4 px-2 py-4 transition-colors hover:bg-line"
                >
                  <span className="truncate font-display text-lg">{d.title || 'Untitled'}</span>
                  <span className="shrink-0 font-mono text-xs text-muted">{d.role}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <NewWorkspaceDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
