import type { CommentDTO, PersonDTO } from '@atelier/shared';
import { Fragment, useEffect, useState } from 'react';
import { api } from '../api/client';
import { Avatar } from '../design-system/Avatar';
import { Button } from '../design-system/Button';
import { Dialog } from '../design-system/Dialog';
import { Skeleton } from '../design-system/Skeleton';
import { toast } from '../design-system/Toast';
import type { CommentAnchor } from './anchors';
import { Composer } from './Composer';
import type { Thread } from './useComments';

export interface Draft {
  anchor: CommentAnchor;
  quote: string;
}

interface Props {
  documentId: string;
  threads: Thread[];
  loaded: boolean;
  error?: Error;
  people: PersonDTO[];
  meId: string;
  /** UX only: the server checks every one of these again. */
  canComment: boolean;
  canResolveAny: boolean;
  isOwner: boolean;
  /** A new comment on the selected text, waiting to be written. */
  draft: Draft | null;
  onDraftDone: () => void;
  active: string | null;
  onActivate: (id: string | null) => void;
  /** Threads whose text was deleted from the document. */
  orphaned: ReadonlySet<string>;
  onClose: () => void;
  /** Refetch after a change, without waiting for the server's signal. */
  onChanged: () => void;
}

const at = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function ago(iso: string) {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000);
  if (minutes > -1) return 'just now';
  if (minutes > -60) return relative.format(minutes, 'minute');
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), 'hour');
  return at.format(new Date(iso));
}

/** The comment's words, with its @mentions picked out. Always rendered as text, never HTML. */
function Body({ comment }: { comment: CommentDTO }) {
  const names = comment.mentions.map((p) => `@${p.name}`);
  if (!names.length) return <>{comment.text}</>;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = comment.text.split(new RegExp(`(${escaped.join('|')})`, 'g'));
  return (
    <>
      {parts.map((part, i) =>
        names.includes(part) ? (
          <strong key={i} className="font-medium text-accent">
            {part}
          </strong>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

export function CommentsPanel(props: Props) {
  const { threads, loaded, error, draft, active, onActivate, onClose } = props;
  const [deleting, setDeleting] = useState<CommentDTO | null>(null);
  const open = threads.filter((t) => !t.comment.resolvedAt);
  const resolved = threads.filter((t) => t.comment.resolvedAt);

  // Bring the selected thread into view, for example after clicking its text in the document.
  useEffect(() => {
    if (!active) return;
    document
      .getElementById(`thread-${active}`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [active, loaded]);

  async function create(body: Record<string, unknown>) {
    try {
      const { comment } = await api<{ comment: CommentDTO }>(
        `/documents/${props.documentId}/comments`,
        { method: 'POST', body },
      );
      props.onChanged();
      return comment;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    }
  }

  async function remove() {
    const comment = deleting;
    setDeleting(null);
    if (!comment) return;
    try {
      await api(`/comments/${comment.id}`, { method: 'DELETE' });
      if (comment.id === active) onActivate(null);
      props.onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function resolve(comment: CommentDTO, value: boolean) {
    try {
      await api(`/comments/${comment.id}`, { method: 'PATCH', body: { resolved: value } });
      if (value && comment.id === active) onActivate(null);
      props.onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const threadProps = { ...props, onDelete: setDeleting, onResolve: resolve, onReply: create };

  return (
    <aside
      aria-labelledby="comments-heading"
      className="fixed inset-y-0 right-0 z-30 flex w-full max-w-sm flex-col border-l border-line bg-surface/90 shadow-soft backdrop-blur-xl"
    >
      <div className="flex items-center justify-between px-6 pt-6">
        <h2 id="comments-heading" className="font-display text-2xl tracking-tight">
          Comments
        </h2>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>

      {props.canComment && (
        <div className="mt-5 px-6">
          {draft ? (
            <div className="rounded-card border border-accent/40 bg-accent/5 p-3">
              <p className="mb-2 line-clamp-3 border-l-2 border-accent pl-3 text-sm text-muted italic">
                {draft.quote}
              </p>
              <Composer
                key={JSON.stringify(draft.anchor)}
                focusOnMount
                label="Comment on the selected text"
                placeholder="Add a comment. Type @ to mention someone."
                submitLabel="Comment"
                people={props.people}
                onCancel={props.onDraftDone}
                onSubmit={async (text, mentions) => {
                  const comment = await create({
                    text,
                    mentions,
                    anchor: draft.anchor,
                    quote: draft.quote,
                  });
                  if (comment) {
                    props.onDraftDone();
                    onActivate(comment.id);
                  }
                  return !!comment;
                }}
              />
            </div>
          ) : (
            <Composer
              label="Comment on the document"
              placeholder="Comment on the whole document, or select text first."
              submitLabel="Comment"
              people={props.people}
              onSubmit={async (text, mentions) => !!(await create({ text, mentions }))}
            />
          )}
        </div>
      )}

      <div className="mt-5 min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        {error && <p className="px-2 text-sm text-danger">{error.message}</p>}
        {!loaded && !error && <Skeleton className="mx-2 h-24" />}
        {loaded && threads.length === 0 && (
          <p className="px-2 text-sm text-muted">
            No comments yet.
            {props.canComment && ' Select some text and choose Comment, or press Ctrl Alt M.'}
          </p>
        )}
        <ol aria-label="Open comments" className="grid gap-3">
          {open.map((t) => (
            <ThreadCard key={t.comment.id} thread={t} {...threadProps} />
          ))}
        </ol>
        {resolved.length > 0 && (
          <details className="mt-6 px-2">
            <summary className="cursor-pointer text-sm text-muted">
              Resolved ({resolved.length})
            </summary>
            <ol aria-label="Resolved comments" className="mt-3 grid gap-3">
              {resolved.map((t) => (
                <ThreadCard key={t.comment.id} thread={t} {...threadProps} />
              ))}
            </ol>
          </details>
        )}
      </div>

      <Dialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={deleting?.parentId ? 'Delete this reply?' : 'Delete this comment?'}
        description={
          deleting?.parentId
            ? 'This cannot be undone.'
            : 'Its replies go too. This cannot be undone.'
        }
      >
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={() => setDeleting(null)}>
            Keep it
          </Button>
          <Button variant="danger" onClick={() => void remove()}>
            Delete
          </Button>
        </div>
      </Dialog>
    </aside>
  );
}

interface ThreadProps extends Props {
  thread: Thread;
  onDelete: (c: CommentDTO) => void;
  onResolve: (c: CommentDTO, value: boolean) => Promise<void>;
  onReply: (body: Record<string, unknown>) => Promise<CommentDTO | null>;
}

function ThreadCard({ thread, ...p }: ThreadProps) {
  const { comment, replies } = thread;
  const [replying, setReplying] = useState(false);
  const isActive = p.active === comment.id;
  const gone = !!comment.anchor && p.orphaned.has(comment.id);
  const canResolve = (comment.author.id === p.meId && p.canComment) || p.canResolveAny;

  const meta = (c: CommentDTO) => {
    const mine = c.author.id === p.meId;
    return (
      <div className="flex items-center gap-2">
        <Avatar id={c.author.id} name={c.author.name} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-medium">{c.author.name}</p>
          <p className="text-xs text-muted">
            <time dateTime={c.createdAt} title={at.format(new Date(c.createdAt))}>
              {ago(c.createdAt)}
            </time>
          </p>
        </div>
        {(mine || p.isOwner) && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={c.parentId ? `Delete reply by ${c.author.name}` : 'Delete comment'}
            onClick={() => p.onDelete(c)}
          >
            Delete
          </Button>
        )}
      </div>
    );
  };

  return (
    <li
      id={`thread-${comment.id}`}
      className={`rounded-card border bg-surface p-4 transition-shadow ${
        isActive ? 'border-accent shadow-soft' : 'border-line'
      }`}
    >
      {comment.anchor &&
        (gone ? (
          <p className="mb-3 text-xs text-muted">
            The text was deleted:{' '}
            <span className="line-through">{comment.quote || 'unknown text'}</span>
          </p>
        ) : (
          <button
            type="button"
            aria-pressed={isActive}
            aria-label={`Show in the document: ${comment.quote ?? ''}`}
            onClick={() => p.onActivate(isActive ? null : comment.id)}
            className="mb-3 line-clamp-2 w-full border-l-2 border-accent/60 pl-3 text-left text-sm text-muted italic hover:text-ink"
          >
            {comment.quote}
          </button>
        ))}
      {meta(comment)}
      <p className="mt-2 text-sm whitespace-pre-wrap wrap-anywhere">
        <Body comment={comment} />
      </p>

      {replies.length > 0 && (
        <ol aria-label="Replies" className="mt-4 grid gap-4 border-l border-line pl-3">
          {replies.map((r) => (
            <li key={r.id}>
              {meta(r)}
              <p className="mt-2 text-sm whitespace-pre-wrap wrap-anywhere">
                <Body comment={r} />
              </p>
            </li>
          ))}
        </ol>
      )}

      {replying ? (
        <div className="mt-4">
          <Composer
            focusOnMount
            label={`Reply to ${comment.author.name}`}
            placeholder="Reply. Type @ to mention someone."
            submitLabel="Reply"
            people={p.people}
            onCancel={() => setReplying(false)}
            onSubmit={async (text, mentions) => {
              const ok = !!(await p.onReply({ text, mentions, parentId: comment.id }));
              if (ok) setReplying(false);
              return ok;
            }}
          />
        </div>
      ) : (
        <div className="mt-3 flex gap-1">
          {p.canComment && !comment.resolvedAt && (
            <Button variant="ghost" size="sm" onClick={() => setReplying(true)}>
              Reply
            </Button>
          )}
          {canResolve && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void p.onResolve(comment, !comment.resolvedAt)}
            >
              {comment.resolvedAt ? 'Reopen' : 'Resolve'}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
