import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

/**
 * One saved version of a document: the whole Yjs state at that moment.
 * WHY whole states, not diffs: any version opens on its own (preview, restore) without replaying
 * a chain, and a lost or pruned snapshot never breaks the others. The cost is size, capped by
 * pruning old automatic versions (see history/snapshots.ts).
 */
const snapshotSchema = new Schema(
  {
    documentId: { type: Schema.Types.ObjectId, ref: 'Document', required: true },
    state: { type: Buffer, required: true, select: false },
    kind: { type: String, enum: ['auto', 'manual', 'restore'], required: true },
    label: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    // Who changed the document since the previous version ("who changed what").
    authors: { type: [Schema.Types.ObjectId], ref: 'User', default: [] },
    stats: {
      chars: { type: Number, required: true },
      added: { type: Number, required: true },
      removed: { type: Number, required: true },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
snapshotSchema.index({ documentId: 1, createdAt: -1 });

export type SnapshotDoc = HydratedDocument<InferSchemaType<typeof snapshotSchema>>;
export const Snapshot = model('Snapshot', snapshotSchema);
