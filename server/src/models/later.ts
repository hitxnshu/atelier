/** Models defined now so the data design is complete, but first used on Days 3 to 5. */
import { ROLES } from '@atelier/shared';
import { Schema, model } from 'mongoose';

const id = Schema.Types.ObjectId;
const createdOnly = { timestamps: { createdAt: true, updatedAt: false } };

export const Snapshot = model(
  'Snapshot',
  new Schema(
    {
      documentId: { type: id, required: true, index: true },
      state: { type: Buffer, required: true },
      createdBy: { type: id, required: true },
    },
    createdOnly,
  ),
);
export const Comment = model(
  'Comment',
  new Schema(
    {
      documentId: { type: id, required: true, index: true },
      authorId: { type: id, required: true },
      text: { type: String, required: true },
      mentions: { type: [id], default: [] },
      parentId: { type: id, default: null },
    },
    createdOnly,
  ),
);
export const ShareLink = model(
  'ShareLink',
  new Schema({
    documentId: { type: id, required: true, index: true },
    token: { type: String, required: true, unique: true },
    role: { type: String, enum: ROLES, required: true },
    expiresAt: { type: Date, default: null },
  }),
);
export const Notification = model(
  'Notification',
  new Schema(
    {
      userId: { type: id, required: true, index: true },
      type: { type: String, required: true },
      refId: { type: id, required: true },
      readAt: { type: Date, default: null },
    },
    createdOnly,
  ),
);
const aiUsage = new Schema({
  userId: { type: id, required: true },
  tokens: { type: Number, default: 0 },
  date: { type: String, required: true }, // YYYY-MM-DD, one row per user per day
});
aiUsage.index({ userId: 1, date: 1 }, { unique: true });
export const AiUsage = model('AiUsage', aiUsage);
