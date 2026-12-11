import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

const documentSchema = new Schema(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    title: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    // Binary Yjs state, used from Day 2. Large, so it is never loaded by default.
    ydocState: { type: Buffer, select: false },
  },
  { timestamps: true },
);
export type DocumentDoc = HydratedDocument<InferSchemaType<typeof documentSchema>>;
export const DocumentModel = model('Document', documentSchema);
