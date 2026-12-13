import Collaboration from '@tiptap/extension-collaboration';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { fadeInFocus, setFocused, useFocusMode } from '../lib/focus';
import './editor.css';
import { Toolbar } from './Toolbar';
import type { Collab } from './useCollab';

interface Props {
  collab: Collab;
  /** UX only. The server already refuses edits from read-only roles. */
  editable: boolean;
}

export function Editor({ collab, editable }: Props) {
  const focused = useFocusMode((s) => s.focused);
  const editor = useEditor({
    editable,
    extensions: [
      // Yjs keeps its own undo history (only your own changes), so TipTap's must be off.
      StarterKit.configure({ undoRedo: false }),
      // The editor's content IS the shared Y.Doc: every keystroke becomes a Yjs update.
      Collaboration.configure({ document: collab.ydoc }),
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
