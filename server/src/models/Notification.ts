import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

/** "Ada mentioned you" or "Ada replied to you". Only ever listed for `userId`. */
const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['mention', 'reply'], required: true },
    // The comment it is about (the data model's refId), and its document for access checks.
    refId: { type: Schema.Types.ObjectId, ref: 'Comment', required: true },
    documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
notificationSchema.index({ userId: 1, createdAt: -1 });

export type NotificationDoc = HydratedDocument<InferSchemaType<typeof notificationSchema>>;
export const Notification = model('Notification', notificationSchema);
