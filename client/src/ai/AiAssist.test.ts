import { Editor } from '@tiptap/react';
import { afterEach, describe, expect, test } from 'vitest';
import * as Y from 'yjs';
import { contentExtensions } from '../editor/extensions';
import { insertContinuation, insertSummary } from './AiAssist';

let editor: Editor | null = null;
afterEach(() => editor?.destroy());

/** A real editor on a fresh Y.Doc, the same content model as the app. */
function editorWith(text: string) {
  editor = new Editor({ extensions: contentExtensions(new Y.Doc()) });
  editor.commands.setContent(`<p>${text}</p>`);
  return editor;
}

/** The top-level blocks as [type, text], plus list items' texts for lists. */
function blocks(e: Editor) {
  const out: { type: string; text: string; items?: string[] }[] = [];
  e.state.doc.forEach((node) => {
    const items: string[] = [];
    if (node.type.name === 'bulletList') node.forEach((item) => items.push(item.textContent));
    out.push({
      type: node.type.name,
      text: node.textContent,
      ...(items.length ? { items } : {}),
      ...(node.type.name === 'heading' ? { level: node.attrs.level as number } : {}),
    });
  });
  return out;
}

describe('inserting AI answers', () => {
  test('a summary becomes a heading and a bulleted list at the top', () => {
    const e = editorWith('Field notes.');
    insertSummary(e, '- Moths gather at dusk\n* They prefer lamps\n\n•  \n');
    const [heading, list, rest] = blocks(e);
    expect(heading).toMatchObject({ type: 'heading', text: 'Summary', level: 3 });
    expect(list).toMatchObject({
      type: 'bulletList',
      items: ['Moths gather at dusk', 'They prefer lamps'],
    });
    expect(rest).toMatchObject({ type: 'paragraph', text: 'Field notes.' });
  });

  test('continued text becomes paragraphs after the last one', () => {
    const e = editorWith('It began at dusk.');
    insertContinuation(e, 'The lamps came on.\nOne by one.\n\nThen the moths.');
    expect(blocks(e).map((b) => b.text)).toEqual([
      'It began at dusk.',
      'The lamps came on. One by one.',
      'Then the moths.',
    ]);
  });

  test('an empty answer changes nothing', () => {
    const e = editorWith('Unchanged.');
    const before = JSON.stringify(e.getJSON());
    insertSummary(e, '  \n- \n');
    insertContinuation(e, '\n\n  ');
    expect(JSON.stringify(e.getJSON())).toBe(before);
  });
});
