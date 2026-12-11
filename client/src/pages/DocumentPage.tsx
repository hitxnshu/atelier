import { can, type DocumentDTO, type Role } from '@atelier/shared';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../api/client';
import { useQuery } from '../api/useQuery';
import { Button } from '../design-system/Button';
import { Dialog } from '../design-system/Dialog';
import { EmptyState } from '../design-system/EmptyState';
import { Skeleton } from '../design-system/Skeleton';
import { toast } from '../design-system/Toast';

export default function DocumentPage() {
  const { documentId = '' } = useParams();
  const { data, error, reload } = useQuery<{ document: DocumentDTO; role: Role }>(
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
  return <Page key={data.document.id} document={data.document} role={data.role} />;
}

function Page({ document: doc, role }: { document: DocumentDTO; role: Role }) {
  const navigate = useNavigate();
  const [title, setTitle] = useState(doc.title);
  const saved = useRef(doc.title);
  const [confirming, setConfirming] = useState(false);
  const canEdit = can(role, 'document:update');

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
      await navigate(`/app/w/${doc.workspaceId}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <article className="mx-auto max-w-[720px]">
      <title>{`${title || 'Untitled'} · Atelier`}</title>
      <div className="mb-10 flex items-center justify-between">
        <Link to={`/app/w/${doc.workspaceId}`} className="text-sm text-muted hover:text-ink">
          ← All documents
        </Link>
        {can(role, 'document:delete') && (
          <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )}
      </div>
      {canEdit ? (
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
      ) : (
        <h1 className="font-serif text-5xl leading-tight tracking-tight wrap-anywhere">
          {title || 'Untitled'}
        </h1>
      )}
      <p className="mt-8 text-lg text-muted">The editor arrives on Day 2.</p>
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
