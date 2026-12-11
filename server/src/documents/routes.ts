import { createDocumentSchema, updateDocumentSchema, type DocumentDTO } from '@atelier/shared';
import { Router, type Response } from 'express';
import { userIdOf } from '../auth/requireAuth';
import { accessOf, requireDocumentRole, requireWorkspaceRole } from '../middleware/requireRole';
import { DocumentModel, type DocumentDoc } from '../models/Document';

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

documentRoutes.get('/:id', requireDocumentRole('document:read'), (_req, res) => {
  res.json({ document: toDTO(documentOf(res)), role: accessOf(res).role });
});

documentRoutes.patch('/:id', requireDocumentRole('document:update'), async (req, res) => {
  const doc = documentOf(res);
  doc.title = updateDocumentSchema.parse(req.body).title;
  await doc.save();
  res.json({ document: toDTO(doc) });
});

documentRoutes.delete('/:id', requireDocumentRole('document:delete'), async (_req, res) => {
  await documentOf(res).deleteOne();
  res.status(204).end();
});
