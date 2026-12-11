import { ROLES } from '@atelier/shared';
import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

const memberSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ROLES, required: true },
  },
  { _id: false },
);

const workspaceSchema = new Schema(
  {
    name: { type: String, required: true },
    members: { type: [memberSchema], required: true },
  },
  // optimisticConcurrency: if two owners demote each other at the same moment, the second
  // save fails instead of leaving the workspace with no owner.
  { timestamps: true, optimisticConcurrency: true },
);
workspaceSchema.index({ 'members.userId': 1 });

export type WorkspaceDoc = HydratedDocument<InferSchemaType<typeof workspaceSchema>>;
export const Workspace = model('Workspace', workspaceSchema);
