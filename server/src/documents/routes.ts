import {
  createDocumentSchema,
  updateDocumentSchema,
  type DocumentDTO,
  type SharedDocumentDTO,
} from '@atelier/shared';
import { Router, type Response } from 'express';
import { userIdOf } from '../auth/requireAuth';
import { revokeCollab } from '../collab/revoke';
import {
  accessOf,
  activeGuestEntry,
  requireDocumentRole,
  requireWorkspaceRole,
} from '../middleware/requireRole';
import { DocumentModel, type DocumentDoc } from '../models/Document';
import { ShareLink } from '../models/ShareLink';

const toDTO = (d: DocumentDoc): DocumentDTO => ({
  id: d.id as string,
  workspaceId: String(d.workspaceId),
  title: d.title ?? '',
  createdBy: String(d.createdBy),
  createdAt: d.createdAt.toISOString(),
  updatedAt: d.updatedAt.toISOString(),
});

function documentOf(res: Response): DocumentDoc {
  const { document } = accessOf(res);
  if (!document) throw new Error('Route is missing requireDocumentRole');
  return document;
}

/** Mounted at /api/workspaces */
export const workspaceDocumentRoutes = Router();

workspaceDocumentRoutes.get(
  '/:id/documents',
  requireWorkspaceRole('document:read'),
  async (_req, res) => {
    const docs = await DocumentModel.find({ workspaceId: accessOf(res).workspace._id }).sort({
      updatedAt: -1,
    });
    res.json({ documents: docs.map(toDTO) });
  },
);

workspaceDocumentRoutes.post(
  '/:id/documents',
  requireWorkspaceRole('document:create'),
  async (req, res) => {
    const { title } = createDocumentSchema.parse(req.body ?? {});
    const doc = await DocumentModel.create({
      workspaceId: accessOf(res).workspace._id,
      title,
      createdBy: userIdOf(req),
    });
    res.status(201).json({ document: toDTO(doc) });
  },
);

/** Mounted at /api/documents */
export const documentRoutes = Router();

/** Documents opened through share links (guest access only). Declared before /:id. */
documentRoutes.get('/shared', async (req, res) => {
  const userId = userIdOf(req);
  const docs = await DocumentModel.find({ 'guests.userId': userId }).sort({ updatedAt: -1 });
  const documents: SharedDocumentDTO[] = docs.flatMap((d) => {
    const guest = activeGuestEntry(d, userId);
    return guest ? [{ ...toDTO(d), role: guest.role }] : [];
  });
  res.json({ documents });
});

documentRoutes.get('/:id', requireDocumentRole('document:read'), (_req, res) => {
  const { role, guest = false } = accessOf(res);
  res.json({ document: toDTO(documentOf(res)), role, guest });
});

documentRoutes.patch('/:id', requireDocumentRole('document:update'), async (req, res) => {
  const doc = documentOf(res);
  doc.title = updateDocumentSchema.parse(req.body).title;
  await doc.save();
  res.json({ document: toDTO(doc) });
});

documentRoutes.delete('/:id', requireDocumentRole('document:delete'), async (_req, res) => {
  const doc = documentOf(res);
  await doc.deleteOne();
  await ShareLink.deleteMany({ documentId: doc._id });
  revokeCollab([String(doc._id)]);
  res.status(204).end();
});
