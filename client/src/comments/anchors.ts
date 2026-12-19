import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
  type ProsemirrorBinding,
} from '@tiptap/y-tiptap';
import type { EditorState } from '@tiptap/pm/state';
import * as Y from 'yjs';

/**
 * Comment anchors are Yjs relative positions: "just after this character", by its Yjs id, not
 * "at offset 42". So a comment keeps pointing at the same words while others edit around them,
 * and adding one never edits the document (Commenters' connections are read-only).
 */
export interface CommentAnchor {
  anchor: unknown;
  head: unknown;
}

/** The live Yjs binding behind the editor, unless it is paused on invalid content. */
function syncState(state: EditorState): ProsemirrorBinding | null {
  const y = ySyncPluginKey.getState(state) as { binding?: ProsemirrorBinding } | undefined;
  return y?.binding && !y.binding.invalidContentError ? y.binding : null;
}

/** The current selection as an anchor plus its text, or null if nothing is selected. */
export function anchorFromSelection(
  state: EditorState,
): { anchor: CommentAnchor; quote: string } | null {
  const { from, to, empty } = state.selection;
  const y = syncState(state);
  if (empty || !y) return null;
  const rel = (pos: number) =>
    Y.relativePositionToJSON(absolutePositionToRelativePosition(pos, y.type, y.mapping));
  return {
    anchor: { anchor: rel(from), head: rel(to) },
    quote: state.doc.textBetween(from, to, ' ').slice(0, 500),
  };
}

/** Where an anchor points now, or null if its text was deleted. */
export function rangeOfAnchor(
  state: EditorState,
  anchor: CommentAnchor,
): { from: number; to: number } | null {
  const y = syncState(state);
  if (!y) return null;
  const abs = (json: unknown) =>
    relativePositionToAbsolutePosition(
      y.doc,
      y.type,
      Y.createRelativePositionFromJSON(json),
      y.mapping,
    );
  try {
    const a = abs(anchor.anchor);
    const b = abs(anchor.head);
    if (a === null || b === null) return null;
    const [from, to] = [Math.min(a, b), Math.max(a, b)];
    return from < to ? { from, to } : null;
  } catch {
    return null; // malformed or from another document
  }
}
