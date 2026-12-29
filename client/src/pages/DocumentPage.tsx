import {
  type AiUsageDTO,
  canOnDocument,
  presenceUserFor,
  type DocumentAccess,
  type DocumentDTO,
  type Role,
} from '@atelier/shared';
import { useEditorState, type Editor as TipTap } from '@tiptap/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api, useAuth } from '../api/client';
import { useQuery } from '../api/useQuery';
import { SharePanel } from '../app/SharePanel';
import { AiMenu, AiResult, insertContinuation, insertSummary } from '../ai/AiAssist';
import { useAiStream } from '../ai/useAiStream';
import { anchorFromSelection, rangeOfAnchor } from '../comments/anchors';
import { CommentsPanel, type Draft } from '../comments/CommentsPanel';
import { useComments } from '../comments/useComments';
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
import { HistoryPanel, versionTitle } from '../history/HistoryPanel';
import { PreviewEditor } from '../history/PreviewEditor';
import { useVersionPreview } from '../history/useVersionPreview';
import { fadeInFocus, setFocused, useFocusMode } from '../lib/focus';

/** Scrolls a comment's highlighted text into view in the editor. */
function scrollToThread(id: string) {
  requestAnimationFrame(() =>
    document.querySelector(`.atelier-prose [data-comment-id="${CSS.escape(id)}"]`)?.scrollIntoView({
      block: 'center',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    }),
  );
}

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
  // One side panel at a time.
  const [panel, setPanel] = useState<'history' | 'comments' | null>(null);
  const historyOpen = panel === 'history';
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);
  const preview = useVersionPreview(doc.id);
  const user = useAuth((s) => s.user);
  const { collab, status, saving, scope, people, localCopy, synced } = useCollab(
    doc.id,
    user?.id ?? '',
  );
  // Before the server answers, follow the REST role. After, follow the live connection, which
  // changes at once if an owner changes this person's role.
  const canEdit = scope ? scope === 'read-write' : canOnDocument(access, 'document:update');
  const others = people.filter((p) => p.id !== user?.id);
  const canComment = canOnDocument(access, 'document:comment');

  // Comments
  const [editor, setEditor] = useState<TipTap | null>(null);
  const comments = useComments(doc.id, collab?.provider ?? null);
  const readers = useQuery<{ people: { id: string; name: string }[] }>(
    `/documents/${doc.id}/people`,
  );
  const mentionable = useMemo(
    () => readers.data?.people.filter((p) => p.id !== user?.id) ?? [],
    [readers.data, user?.id],
  );
  const openCount = comments.threads.filter((t) => !t.comment.resolvedAt).length;

  // AI: for people who can edit, when the server has it switched on.
  const aiUsage = useQuery<AiUsageDTO>('/ai/usage');
  const ai = useAiStream(doc.id, aiUsage.reload);
  const showAi = canEdit && !!aiUsage.data?.enabled && !preview.selected;
  function insertAi() {
    if (!editor || !ai.text) return;
    // Inserted as this person's own edit, through their permission-checked connection.
    if (ai.action === 'summarize') insertSummary(editor, ai.text);
    else insertContinuation(editor, ai.text);
    ai.reset();
    toast.success('Added to the document.');
  }
  const [draft, setDraft] = useState<Draft | null>(null);
  const [activeThread, setActiveThread] = useState<string | null>(null);
  const highlightThreads = useMemo(
    () =>
      comments.threads.flatMap(({ comment }) =>
        comment.anchor && !comment.resolvedAt ? [{ id: comment.id, anchor: comment.anchor }] : [],
      ),
    [comments.threads],
  );
  // Threads whose text is gone. Only judged after the server's copy arrived: before that, the
  // text may simply not be here yet.
  const orphanKey = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e && synced
        ? highlightThreads
            .filter((t) => !rangeOfAnchor(e.state, t.anchor))
            .map((t) => t.id)
            .join(',')
        : '',
  });
  const orphaned = useMemo(() => new Set(orphanKey ? orphanKey.split(',') : []), [orphanKey]);

  const startComment = useCallback(() => {
    const picked = editor && anchorFromSelection(editor.state);
    preview.select(null);
    setPanel('comments');
    if (picked) setDraft(picked);
  }, [editor, preview]);

  // Ctrl+Alt+M (as in other editors) comments on the selection.
  useEffect(() => {
    if (!canComment) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.code !== 'KeyM') return;
      // AltGr arrives as Ctrl+Alt on Windows; leave it to type its character.
      if (e.getModifierState('AltGraph')) return;
      e.preventDefault();
      startComment();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [canComment, startComment]);

  // Selecting a thread in the panel scrolls its text into view.
  const showInText = useCallback((id: string | null) => {
    setActiveThread(id);
    if (id) scrollToThread(id);
  }, []);
  // Clicking highlighted text opens its thread.
  const openThread = useCallback((id: string) => {
    setPanel('comments');
    setActiveThread(id);
  }, []);

  // ?comment=<id>, from a notification: open that thread once the comments have loaded.
  const [search, setSearch] = useSearchParams();
  const linked = search.get('comment');
  const [opened, setOpened] = useState<{ link: string; thread: string | null } | null>(null);
  // Adjusting state while rendering (not in an effect), as React recommends for derived state.
  if (!linked && opened) setOpened(null);
  if (linked && comments.loaded && linked !== opened?.link) {
    const all = comments.threads.flatMap((t) => [t.comment, ...t.replies]);
    const target = all.find((c) => c.id === linked);
    const thread = target ? (target.parentId ?? target.id) : null;
    setOpened({ link: linked, thread });
    setPanel('comments');
    setActiveThread(thread);
  }
  // Then the outside effects, once per link: tidy the URL and scroll to the text.
  useEffect(() => {
    if (!opened) return;
    setSearch({}, { replace: true });
    if (opened.thread) scrollToThread(opened.thread);
    else toast.error('That comment was deleted.');
    // setSearch changes on every navigation; this must run once per link, not per navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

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

  async function restore() {
    const version = preview.selected;
    if (!version) return;
    setConfirmRestore(false);
    try {
      await api(`/documents/${doc.id}/versions/${version.id}/restore`, { method: 'POST' });
      preview.select(null);
      setHistoryKey((k) => k + 1);
      toast.success('Restored. Everyone now sees this version.');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <article
      className={`mx-auto max-w-[720px] transition-[margin] duration-500 ease-[var(--ease-calm)] motion-reduce:transition-none ${
        // Make room for the history panel on wide screens; on small ones it overlays.
        panel ? 'min-[1100px]:mr-[25rem]' : ''
      }`}
    >
      <title>{`${title || 'Untitled'} · Atelier`}</title>
      <div
        className={`mb-10 flex flex-wrap items-center justify-between gap-3 ${fadeInFocus(focused)}`}
      >
        <Link
          to={access.guest ? '/app' : `/app/w/${doc.workspaceId}`}
          className="text-sm text-muted hover:text-ink"
        >
          {access.guest ? '← Home' : '← All documents'}
        </Link>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Presence people={others} />
          <StatusPill status={status} saving={saving} />
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={panel === 'comments'}
            onClick={() => setPanel((p) => (p === 'comments' ? null : 'comments'))}
          >
            Comments
            {openCount > 0 && (
              <span className="font-mono text-xs text-muted">
                {openCount}
                <span className="sr-only"> open</span>
              </span>
            )}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={historyOpen}
            onClick={() => {
              setPanel((p) => (p === 'history' ? null : 'history'));
              preview.select(null);
            }}
          >
            History
          </Button>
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
            className="field-sizing-content w-full resize-none bg-transparent font-display text-5xl leading-tight tracking-tight outline-none placeholder:text-muted"
          />
        </h1>
      ) : (
        <h1 className="font-display text-5xl leading-tight tracking-tight wrap-anywhere">
          {title || 'Untitled'}
        </h1>
      )}
      <OfflineBanner status={status} saving={saving} localCopy={localCopy} />
      {preview.selected && (
        <div
          role="status"
          className="mt-8 flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 text-sm"
        >
          <span className="mr-auto">
            Previewing <strong className="font-medium">{versionTitle(preview.selected)}</strong>
          </span>
          {canEdit && (
            <Button size="sm" onClick={() => setConfirmRestore(true)}>
              Restore this version
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => preview.select(null)}>
            Back to current
          </Button>
        </div>
      )}
      {preview.selected && (
        <div className="mt-8">
          {preview.bytes ? <PreviewEditor state={preview.bytes} /> : <Skeleton className="h-40" />}
        </div>
      )}
      {showAi && ai.action === 'summarize' && <AiResult ai={ai} onInsert={insertAi} />}
      {/* Kept mounted while previewing, so the live editor keeps its place and connection. */}
      <div className="mt-8" hidden={!!preview.selected}>
        {status === 'denied' ? (
          <p className="text-muted">You no longer have access to this document.</p>
        ) : collab ? (
          <Editor
            collab={collab}
            editable={canEdit}
            me={presenceUserFor(user?.id ?? '', user?.name ?? '')}
            threads={highlightThreads}
            activeThread={panel === 'comments' ? activeThread : null}
            onActivateThread={openThread}
            onComment={canComment ? startComment : undefined}
            onReady={setEditor}
            toolbarExtra={
              showAi && aiUsage.data ? (
                <AiMenu
                  usage={aiUsage.data}
                  busy={ai.status === 'streaming'}
                  onRun={(action) => void ai.run(action)}
                />
              ) : null
            }
          />
        ) : (
          <Skeleton className="h-40" />
        )}
      </div>
      {showAi && ai.action === 'continue' && <AiResult ai={ai} onInsert={insertAi} />}
      {historyOpen && (
        <HistoryPanel
          documentId={doc.id}
          canSave={canEdit}
          selected={preview.selected}
          onSelect={preview.select}
          onClose={() => {
            setPanel(null);
            preview.select(null);
          }}
          refreshKey={historyKey}
        />
      )}
      {panel === 'comments' && (
        <CommentsPanel
          documentId={doc.id}
          threads={comments.threads}
          loaded={comments.loaded}
          error={comments.error}
          people={mentionable}
          meId={user?.id ?? ''}
          canComment={canComment}
          canResolveAny={canEdit}
          isOwner={access.role === 'owner' && !access.guest}
          draft={draft}
          onDraftDone={() => setDraft(null)}
          active={activeThread}
          onActivate={showInText}
          orphaned={orphaned}
          onClose={() => {
            setPanel(null);
            setDraft(null);
            setActiveThread(null);
          }}
          onChanged={comments.reload}
        />
      )}
      <Dialog
        open={confirmRestore}
        onOpenChange={setConfirmRestore}
        title="Restore this version?"
        description="Everyone's editor changes to this version right away. The current text is saved as a version first, so you can undo this."
      >
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={() => setConfirmRestore(false)}>
            Cancel
          </Button>
          <Button onClick={() => void restore()}>Restore</Button>
        </div>
      </Dialog>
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
