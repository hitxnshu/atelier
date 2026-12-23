import { Editor } from '@tiptap/react';
import { afterEach, expect, test } from 'vitest';
import * as Y from 'yjs';
import { contentExtensions } from '../editor/extensions';
import { anchorFromSelection, rangeOfAnchor } from './anchors';

let editor: Editor | null = null;
afterEach(() => editor?.destroy());

test('an anchor follows its words as text is added before them, and is gone once they are deleted', () => {
  editor = new Editor({ extensions: contentExtensions(new Y.Doc()) });
  const e = editor;
  e.commands.setContent('<p>Hello world</p>');
  // "world" is positions 7 to 12 (the paragraph opens at 0, its text starts at 1).
  e.commands.setTextSelection({ from: 7, to: 12 });
  const picked = anchorFromSelection(e.state);
  expect(picked?.quote).toBe('world');
  if (!picked) return;

  e.commands.insertContentAt(1, 'Big ');
  const moved = rangeOfAnchor(e.state, picked.anchor);
  expect(moved && e.state.doc.textBetween(moved.from, moved.to)).toBe('world');

  if (moved) e.commands.deleteRange(moved);
  expect(rangeOfAnchor(e.state, picked.anchor)).toBeNull();
});

test('nothing selected gives no anchor', () => {
  editor = new Editor({ extensions: contentExtensions(new Y.Doc()) });
  editor.commands.setContent('<p>Hello</p>');
  editor.commands.setTextSelection(2);
  expect(anchorFromSelection(editor.state)).toBeNull();
});
