import { z } from 'zod';
import { objectIdSchema } from './common';

/**
 * A Yjs relative position as JSON (a few small ids). Bounded, because it is stored and sent to
 * everyone who opens the document.
 */
const relativePosition = z.unknown().refine((v) => JSON.stringify(v ?? null).length <= 512, {
  message: 'Position too large',
});

/** Where a comment points in the text. Relative positions follow the text as people edit. */
export const commentAnchorSchema = z.object({ anchor: relativePosition, head: relativePosition });

export const MAX_MENTIONS = 20;

export const createCommentSchema = z
  .object({
    text: z.string().trim().min(1, 'Write something first').max(2000),
    // A reply. Replies go one level deep and have no anchor of their own.
    parentId: objectIdSchema.optional(),
    anchor: commentAnchorSchema.optional(),
    // The text that was selected, shown if the anchored text is later deleted.
    quote: z.string().max(500).optional(),
    // User ids. The server keeps only people who can read the document.
    mentions: z.array(objectIdSchema).max(MAX_MENTIONS).default([]),
  })
  .refine((c) => !(c.parentId && c.anchor), {
    message: 'Replies have no anchor',
    path: ['anchor'],
  });
export type CreateCommentInput = z.input<typeof createCommentSchema>;

export const updateCommentSchema = z
  .object({
    text: z.string().trim().min(1).max(2000).optional(),
    resolved: z.boolean().optional(),
  })
  .refine((c) => c.text !== undefined || c.resolved !== undefined, {
    message: 'Nothing to change',
  });
export type UpdateCommentInput = z.input<typeof updateCommentSchema>;

export const markNotificationsReadSchema = z.union([
  z.object({ ids: z.array(objectIdSchema).min(1).max(100) }),
  z.object({ all: z.literal(true) }),
]);
