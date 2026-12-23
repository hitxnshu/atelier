import type { PresenceUser } from '@atelier/shared';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor as TipTap } from '@tiptap/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { CommentHighlights, setHighlights, type HighlightThread } from '../comments/highlights';
import { fadeInFocus, setFocused, useFocusMode } from '../lib/focus';
import { presenceColor } from '../design-system/Avatar';
import './cursors.css';
import './editor.css';
import { contentExtensions } from './extensions';
import { Toolbar } from './Toolbar';
import type { Collab } from './useCollab';

interface Props {
  collab: Collab;
  /** UX only. The server already refuses edits from read-only roles. */
  editable: boolean;
  /** Shown to others; the server replaces it with the same data from the session anyway. */
  me: PresenceUser;
  /** Open comment threads to draw over the text, and the selected one. */
  threads?: HighlightThread[];
  activeThread?: string | null;
  onActivateThread?: (id: string) => void;
  /** Shown as a "Comment" button on a text selection, for people who may comment. */
  onComment?: () => void;
  /** Hands the editor to the page, which reads selections and anchors from it. */
  onReady?: (editor: TipTap | null) => void;
  /** More controls beside the formatting toolbar (the AI menu). */
  toolbarExtra?: ReactNode;
}

/** Draws someone else's caret. Built with DOM calls, so a name is always text, never HTML. */
function renderCaret(user: Partial<PresenceUser>): HTMLElement {
  const caret = document.createElement('span');
  caret.className = 'collaboration-carets__caret';
  caret.style.setProperty('--caret-color', presenceColor(user.slot ?? 1));
  const label = document.createElement('span');
  label.className = 'collaboration-carets__label';
  label.textContent = user.name ?? '';
  caret.append(label);
  return caret;
}

const NO_THREADS: HighlightThread[] = [];

export function Editor({
  collab,
  editable,
  me,
  threads = NO_THREADS,
  activeThread = null,
  onActivateThread,
  onComment,
  onReady,
  toolbarExtra,
}: Props) {
  const focused = useFocusMode((s) => s.focused);
  const editor = useEditor({
    editable,
    extensions: [
      ...contentExtensions(collab.ydoc),
      // Live cursors travel as Yjs awareness (presence) data, never as document content.
      CollaborationCaret.configure({
        provider: collab.provider,
        user: me,
        render: renderCaret,
        selectionRender: (user: Partial<PresenceUser>) => ({
          class: 'collaboration-carets__selection',
          style: `--caret-color: ${presenceColor(user.slot ?? 1)}`,
        }),
      }),
      CommentHighlights,
      Placeholder.configure({ placeholder: editable ? 'Start writing…' : 'Nothing here yet.' }),
    ],
    editorProps: {
      attributes: {
        class: 'atelier-prose',
        'aria-label': 'Document body',
        ...(editable ? {} : { 'aria-readonly': 'true' }),
      },
    },
    // Only typing (a local change to the document) starts focus mode, not remote edits.
    onUpdate: ({ transaction }) => {
      if (!transaction.getMeta('y-sync$')) setFocused(true);
    },
  });

  // The role can change while the page is open (an owner changed it), so follow it live.
  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (!editor) return;
    onReady?.(editor);
    return () => onReady?.(null);
  }, [editor, onReady]);

  useEffect(() => {
    if (editor && !editor.isDestroyed)
      editor.view.dispatch(
        setHighlights(editor.state, {
          threads,
          active: activeThread,
          onActivate: onActivateThread,
        }),
      );
  }, [editor, threads, activeThread, onActivateThread]);

  // Where the "Comment" button goes: just under the end of the selection.
  const wrapper = useRef<HTMLDivElement>(null);
  const bubble = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e || !onComment || e.state.selection.empty || !wrapper.current) return null;
      const end = e.view.coordsAtPos(e.state.selection.to);
      const box = wrapper.current.getBoundingClientRect();
      return { top: Math.round(end.bottom - box.top + 8), left: Math.round(end.left - box.left) };
    },
    equalityFn: (a, b) => a?.top === b?.top && a?.left === b?.left,
  });

  return (
    <div ref={wrapper} className="relative">
      {editable && editor && (
        <div className={`sticky top-3 z-20 mb-8 ${fadeInFocus(focused)}`}>
          <div className="flex flex-wrap items-center gap-2">
            <Toolbar editor={editor} className="w-fit" />
            {toolbarExtra && (
              <div className="rounded-card border border-line bg-surface/80 p-1 shadow-soft backdrop-blur-xl">
                {toolbarExtra}
              </div>
            )}
          </div>
        </div>
      )}
      <EditorContent editor={editor} />
      {bubble && onComment && (
        <button
          type="button"
          // Keep the selection: a mousedown on a button would otherwise clear it.
          onMouseDown={(e) => e.preventDefault()}
          onClick={onComment}
          style={{ top: bubble.top, left: bubble.left }}
          className="pop absolute z-20 -translate-x-1/2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium shadow-soft transition-colors hover:border-accent hover:text-accent"
        >
          Comment <kbd className="ml-1 font-mono text-[10px] text-muted">Ctrl Alt M</kbd>
        </button>
      )}
    </div>
  );
}
