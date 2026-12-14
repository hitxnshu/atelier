import { SHARE_ROLES } from '@atelier/shared';
import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

const shareLinkSchema = new Schema(
  {
    documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true, index: true },
    // WHY a hash: the raw token is a password for the document. Storing only its SHA-256 means a
    // database leak does not leak working links. The raw token is shown once, when created.
    tokenHash: { type: String, required: true, unique: true },
    role: { type: String, enum: SHARE_ROLES, required: true },
    expiresAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
export type ShareLinkDoc = HydratedDocument<InferSchemaType<typeof shareLinkSchema>>;
export const ShareLink = model('ShareLink', shareLinkSchema);
