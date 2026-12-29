import { can, type DocumentDTO, type WorkspaceDTO } from '@atelier/shared';
import { motion } from 'motion/react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api/client';
import { useQuery } from '../api/useQuery';
import { useWorkspaces } from '../api/workspaces';
import { Members } from '../app/Members';
import { Button } from '../design-system/Button';
import { EmptyState } from '../design-system/EmptyState';
import { Popover } from '../design-system/Popover';
import { Skeleton } from '../design-system/Skeleton';
import { toast } from '../design-system/Toast';
import { listItem, listStagger } from '../lib/motion';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export default function WorkspacePage() {
  const { workspaceId = '' } = useParams();
  const ws = useQuery<{ workspace: WorkspaceDTO }>(`/workspaces/${workspaceId}`);
  const docs = useQuery<{ documents: DocumentDTO[] }>(`/workspaces/${workspaceId}/documents`);
  const loadWorkspaces = useWorkspaces((s) => s.load);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  async function newDocument() {
    setBusy(true);
    try {
      const { document } = await api<{ document: DocumentDTO }>(
        `/workspaces/${workspaceId}/documents`,
        { method: 'POST', body: {} },
      );
      await navigate(`/app/d/${document.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const error = ws.error ?? docs.error;
  if (error)
    return (
      <EmptyState
        title="This door is closed"
        action={
          <Button
            onClick={() => {
              ws.reload();
              docs.reload();
            }}
          >
            Try again
          </Button>
        }
      >
        {error.message}
      </EmptyState>
    );

  const workspace = ws.data?.workspace;
  const documents = docs.data?.documents;
  if (!workspace || !documents)
    return (
      <div className="mx-auto grid max-w-3xl gap-4" role="status" aria-label="Loading">
        <Skeleton className="mb-6 h-12 w-1/2" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
    );

  const canCreate = can(workspace.role, 'document:create');
  const create = (
    <Button disabled={busy} onClick={() => void newDocument()}>
      New document
    </Button>
  );
  return (
    <div className="mx-auto max-w-3xl">
      <title>{`${workspace.name} · Atelier`}</title>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="min-w-0 font-display text-4xl tracking-tight wrap-anywhere">
          {workspace.name}
        </h1>
        <div className="flex gap-3">
          <Popover label="Members" trigger={<Button variant="secondary">Members</Button>}>
            <Members
              workspaceId={workspace.id}
              role={workspace.role}
              onChange={() => {
                ws.reload();
                void loadWorkspaces();
              }}
            />
          </Popover>
          {canCreate && documents.length > 0 && create}
        </div>
      </div>
      {documents.length === 0 ? (
        <EmptyState title="Nothing written yet" action={canCreate ? create : undefined}>
          {canCreate
            ? 'Every good document starts as a blank page.'
            : 'Documents will appear here once someone writes one.'}
        </EmptyState>
      ) : (
        <motion.ul
          variants={listStagger}
          initial="hidden"
          animate="show"
          className="mt-10 divide-y divide-line border-y border-line"
        >
          {documents.map((d) => (
            <motion.li key={d.id} variants={listItem}>
              <Link
                to={`/app/d/${d.id}`}
                className="flex items-baseline justify-between gap-4 px-2 py-5 transition-colors hover:bg-line"
              >
                <span className="truncate font-display text-lg">{d.title || 'Untitled'}</span>
                <time dateTime={d.updatedAt} className="shrink-0 font-mono text-xs text-muted">
                  {when.format(new Date(d.updatedAt))}
                </time>
              </Link>
            </motion.li>
          ))}
        </motion.ul>
      )}
    </div>
  );
}
