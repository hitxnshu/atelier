import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { rangeOfAnchor, type CommentAnchor } from './anchors';

export interface HighlightThread {
  id: string;
  anchor: CommentAnchor;
}
interface HighlightState {
  threads: HighlightThread[];
  active: string | null;
  /** Called when someone clicks highlighted text. */
  onActivate?: (id: string) => void;
}

export const commentHighlightsKey = new PluginKey<HighlightState>('commentHighlights');

/** Tells the editor which threads to draw and which one is selected. */
export const setHighlights = (state: EditorState, next: HighlightState) =>
  state.tr.setMeta(commentHighlightsKey, next).setMeta('addToHistory', false);

/**
 * Draws open comment threads as a tint over their text.
 *
 * WHY decorations, not marks: a mark would be a change to the shared document, which Commenters
 * may not make (their connection is read-only), and which would reach everyone's undo history.
 * Decorations are only drawn locally, from the anchors the server sends.
 */
export const CommentHighlights = Extension.create({
  name: 'commentHighlights',
  addProseMirrorPlugins() {
    // The anchors are resolved again only when the document or the threads change.
    let cache: { doc: unknown; value: HighlightState; set: DecorationSet } | null = null;
    return [
      new Plugin<HighlightState>({
        key: commentHighlightsKey,
        state: {
          init: () => ({ threads: [], active: null }),
          apply: (tr, value) => tr.getMeta(commentHighlightsKey) ?? value,
        },
        props: {
          decorations(state) {
            const value = commentHighlightsKey.getState(state);
            if (!value?.threads.length) return DecorationSet.empty;
            if (cache?.doc === state.doc && cache.value === value) return cache.set;
            const decorations = value.threads.flatMap(({ id, anchor }) => {
              const range = rangeOfAnchor(state, anchor);
              if (!range) return []; // its text was deleted; the panel says so
              return [
                Decoration.inline(range.from, range.to, {
                  class: id === value.active ? 'comment-mark is-active' : 'comment-mark',
                  'data-comment-id': id,
                }),
              ];
            });
            const set = DecorationSet.create(state.doc, decorations);
            cache = { doc: state.doc, value, set };
            return set;
          },
          handleClick(view, pos) {
            const value = commentHighlightsKey.getState(view.state);
            const hit = value?.threads.find(({ anchor }) => {
              const range = rangeOfAnchor(view.state, anchor);
              return range && pos >= range.from && pos <= range.to;
            });
            if (hit) value?.onActivate?.(hit.id);
            return false; // still place the caret
          },
        },
      }),
    ];
  },
});
