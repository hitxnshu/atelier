/** Models defined now so the data design is complete, but first used on Days 4 and 5.
 * Snapshot moved to its own file on Day 4; Comment and Notification follow with their routes. */
import { Schema, model } from 'mongoose';

const id = Schema.Types.ObjectId;
const createdOnly = { timestamps: { createdAt: true, updatedAt: false } };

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
