import { SHARE_ROLES } from '@atelier/shared';
import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

/** Someone who can open this one document through a share link, without joining the workspace. */
const guestSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: SHARE_ROLES, required: true },
    // Which link let them in, so revoking that link removes them.
    linkId: { type: Schema.Types.ObjectId, ref: 'ShareLink', required: true },
    // Copied from the link when they joined. WHY: an expiring link must end access for people
    // who already joined, not only stop new joins. null means no end date.
    expiresAt: { type: Date, default: null },
  },
  { _id: false },
);

const documentSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    title: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // Binary Yjs state, used from Day 2. Large, so it is never loaded by default.
    ydocState: { type: Buffer, select: false },
    guests: { type: [guestSchema], default: [] },
  },
  { timestamps: true },
);
documentSchema.index({ 'guests.userId': 1 });

export type DocumentDoc = HydratedDocument<InferSchemaType<typeof documentSchema>>;
export const DocumentModel = model('Document', documentSchema);
