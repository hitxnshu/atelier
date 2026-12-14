import type { PresenceUser } from '@atelier/shared';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect } from 'react';
import StarterKit from '@tiptap/starter-kit';
import { fadeInFocus, setFocused, useFocusMode } from '../lib/focus';
import { presenceColor } from '../design-system/Avatar';
import './cursors.css';
import './editor.css';
import { Toolbar } from './Toolbar';
import type { Collab } from './useCollab';

interface Props {
  collab: Collab;
  /** UX only. The server already refuses edits from read-only roles. */
  editable: boolean;
  /** Shown to others; the server replaces it with the same data from the session anyway. */
  me: PresenceUser;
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

export function Editor({ collab, editable, me }: Props) {
  const focused = useFocusMode((s) => s.focused);
  const editor = useEditor({
    editable,
    extensions: [
      // Yjs keeps its own undo history (only your own changes), so TipTap's must be off.
      StarterKit.configure({ undoRedo: false }),
      // The editor's content IS the shared Y.Doc: every keystroke becomes a Yjs update.
      Collaboration.configure({ document: collab.ydoc }),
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
      TaskList,
      TaskItem.configure({ nested: true }),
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

  return (
    <div>
      {editable && editor && (
        <div className={`sticky top-3 z-20 mb-8 ${fadeInFocus(focused)}`}>
          <Toolbar editor={editor} className="w-fit" />
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
