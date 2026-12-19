import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * A comment on a document, or a reply to one.
 * WHY anchors are Yjs relative positions and not marks in the document: a Commenter's connection
 * is read-only, so they could never add a mark. Relative positions point at Yjs items, so they
 * follow the text as people edit around it, and need no write access.
 */
const commentSchema = new Schema(
  {
    documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true },
    mentions: { type: [Schema.Types.ObjectId], ref: 'User', default: [] },
    parentId: { type: Schema.Types.ObjectId, ref: 'Comment', default: null },
    anchor: { type: Schema.Types.Mixed, default: null },
    quote: { type: String, default: null },
    resolvedAt: { type: Date, default: null },
    editedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
commentSchema.index({ documentId: 1, createdAt: 1 });

export type CommentDoc = HydratedDocument<InferSchemaType<typeof commentSchema>>;
export const Comment = model('Comment', commentSchema);
