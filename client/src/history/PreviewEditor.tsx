import { EditorContent, useEditor } from '@tiptap/react';
import { useEffect, useMemo } from 'react';
import * as Y from 'yjs';
import { contentExtensions } from '../editor/extensions';
import '../editor/editor.css';

/**
 * An old version, read-only. It loads the saved state into a throwaway Y.Doc that is never
 * connected to anything, so looking at history can't change the live document.
 */
export function PreviewEditor({ state }: { state: Uint8Array }) {
  const ydoc = useMemo(() => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    return doc;
  }, [state]);
  useEffect(() => () => ydoc.destroy(), [ydoc]);

  const editor = useEditor(
    {
      editable: false,
      extensions: contentExtensions(ydoc),
      editorProps: {
        attributes: {
          class: 'atelier-prose',
          'aria-label': 'Version preview',
          'aria-readonly': 'true',
        },
      },
    },
    [ydoc],
  );
  return <EditorContent editor={editor} />;
}
