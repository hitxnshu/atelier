import Collaboration from '@tiptap/extension-collaboration';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import StarterKit from '@tiptap/starter-kit';
import type * as Y from 'yjs';

/**
 * The document's content model: the same for the live editor and the history preview, so an old
 * version renders exactly as it was written.
 */
export const contentExtensions = (ydoc: Y.Doc) => [
  // Yjs keeps its own undo history (only your own changes), so TipTap's must be off.
  StarterKit.configure({ undoRedo: false }),
  // The editor's content IS the shared Y.Doc: every keystroke becomes a Yjs update.
  Collaboration.configure({ document: ydoc }),
  TaskList,
  TaskItem.configure({ nested: true }),
];
