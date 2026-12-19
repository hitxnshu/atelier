import {
  canOnDocument,
  presenceUserFor,
  type DocumentAccess,
  type DocumentDTO,
  type Role,
} from '@atelier/shared';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, useAuth } from '../api/client';
import { useQuery } from '../api/useQuery';
import { SharePanel } from '../app/SharePanel';
import { Button } from '../design-system/Button';
import { Dialog } from '../design-system/Dialog';
import { EmptyState } from '../design-system/EmptyState';
import { Popover } from '../design-system/Popover';
import { Skeleton } from '../design-system/Skeleton';
import { toast } from '../design-system/Toast';
import { Editor } from '../editor/Editor';
import { OfflineBanner } from '../editor/OfflineBanner';
import { Presence } from '../editor/Presence';
import { StatusPill } from '../editor/StatusPill';
import { useCollab } from '../editor/useCollab';
import { fadeInFocus, setFocused, useFocusMode } from '../lib/focus';

export default function DocumentPage() {
  const { documentId = '' } = useParams();
  const { data, error, reload } = useQuery<{ document: DocumentDTO; role: Role; guest: boolean }>(
    `/documents/${documentId}`,
  );
  if (error)
    return (
      <EmptyState title="We can't open this" action={<Button onClick={reload}>Try again</Button>}>
        {error.message}
      </EmptyState>
    );
  if (!data)
    return (
      <div className="mx-auto max-w-[720px]" role="status" aria-label="Loading">
        <Skeleton className="h-14 w-2/3" />
      </div>
    );
  return (
    <Page
      key={data.document.id}
      document={data.document}
      access={{ role: data.role, guest: data.guest }}
      onAccessChange={reload}
    />
  );
}

interface PageProps {
  document: DocumentDTO;
  access: DocumentAccess;
  /** Re-reads the document and role, after the server reports a change of access. */
  onAccessChange: () => void;
}

function Page({ document: doc, access, onAccessChange }: PageProps) {
  const navigate = useNavigate();
  const [title, setTitle] = useState(doc.title);
  const saved = useRef(doc.title);
  const [confirming, setConfirming] = useState(false);
  const user = useAuth((s) => s.user);
  const { collab, status, saving, scope, people, localCopy } = useCollab(doc.id, user?.id ?? '');
  // Before the server answers, follow the REST role. After, follow the live connection, which
  // changes at once if an owner changes this person's role.
  const canEdit = scope ? scope === 'read-write' : canOnDocument(access, 'document:update');
  const others = people.filter((p) => p.id !== user?.id);

  // A changed scope means the role changed: re-read it so the title and buttons follow.
  const lastScope = useRef(scope);
  useEffect(() => {
    if (!scope) return;
    if (lastScope.current && lastScope.current !== scope) onAccessChange();
    lastScope.current = scope;
  }, [scope, onAccessChange]);
  // Access removed while open: re-reading the document shows the no-access page.
  useEffect(() => {
    if (status !== 'denied') return;
    toast.error('You no longer have access to this document.');
    onAccessChange();
  }, [status, onAccessChange]);
  const focused = useFocusMode((s) => s.focused);
  useEffect(() => () => setFocused(false), []);

  async function save() {
    const next = title.trim();
    if (next === saved.current) return;
    try {
      await api(`/documents/${doc.id}`, { method: 'PATCH', body: { title: next } });
      saved.current = next;
    } catch (e) {
      toast.error(`The title was not saved. ${(e as Error).message}`);
    }
  }
  async function remove() {
    try {
      await api(`/documents/${doc.id}`, { method: 'DELETE' });
      await navigate(access.guest ? '/app' : `/app/w/${doc.workspaceId}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <article className="mx-auto max-w-[720px]">
      <title>{`${title || 'Untitled'} · Atelier`}</title>
      <div className={`mb-10 flex items-center justify-between gap-3 ${fadeInFocus(focused)}`}>
        <Link
          to={access.guest ? '/app' : `/app/w/${doc.workspaceId}`}
          className="text-sm text-muted hover:text-ink"
        >
          {access.guest ? '← Home' : '← All documents'}
        </Link>
        <div className="flex items-center gap-2">
          <Presence people={others} />
          <StatusPill status={status} saving={saving} />
          {canOnDocument(access, 'document:share') && (
            <Popover
              label="Share"
              trigger={
                <Button variant="secondary" size="sm">
                  Share
                </Button>
              }
            >
              <SharePanel documentId={doc.id} />
            </Popover>
          )}
          {canOnDocument(access, 'document:delete') && (
            <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          )}
        </div>
      </div>
      {canEdit ? (
        // The page heading is the editable title itself.
        <h1>
          <textarea
            aria-label="Document title"
            rows={1}
            value={title}
            maxLength={200}
            placeholder="Untitled"
            onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
            onBlur={() => void save()}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              e.currentTarget.blur(); // blur saves
            }}
            className="field-sizing-content w-full resize-none bg-transparent font-serif text-5xl leading-tight tracking-tight outline-none placeholder:text-muted"
          />
        </h1>
      ) : (
        <h1 className="font-serif text-5xl leading-tight tracking-tight wrap-anywhere">
          {title || 'Untitled'}
        </h1>
      )}
      <OfflineBanner status={status} saving={saving} localCopy={localCopy} />
      <div className="mt-8">
        {status === 'denied' ? (
          <p className="text-muted">You no longer have access to this document.</p>
        ) : collab ? (
          <Editor
            collab={collab}
            editable={canEdit}
            me={presenceUserFor(user?.id ?? '', user?.name ?? '')}
          />
        ) : (
          <Skeleton className="h-40" />
        )}
      </div>
      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete this document?"
        description="This cannot be undone."
      >
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={() => setConfirming(false)}>
            Keep it
          </Button>
          <Button variant="danger" onClick={() => void remove()}>
            Delete
          </Button>
        </div>
      </Dialog>
    </article>
  );
}
