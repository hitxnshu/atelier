import { createVersionSchema, objectIdSchema, type VersionDTO } from '@atelier/shared';
import { Router, type Response } from 'express';
import { userIdOf } from '../auth/requireAuth';
import { getCollab } from '../collab/registry';
import { notFound } from '../lib/httpError';
import { accessOf, requireDocumentRole } from '../middleware/requireRole';
import type { DocumentDoc } from '../models/Document';
import { Snapshot, type SnapshotDoc } from '../models/Snapshot';
import { User } from '../models/User';
import { restoreVersion } from './restore';
import { takeSnapshot } from './snapshots';

function documentOf(res: Response): DocumentDoc {
  const { document } = accessOf(res);
  if (!document) throw new Error('Route is missing requireDocumentRole');
  return document;
}

/** Names for everyone mentioned in these versions, in one query. */
async function namesFor(snapshots: SnapshotDoc[]): Promise<Map<string, string>> {
  const ids = new Set<string>();
  for (const s of snapshots) {
    if (s.createdBy) ids.add(String(s.createdBy));
    for (const a of s.authors) ids.add(String(a));
  }
  const users = await User.find({ _id: { $in: [...ids] } }).select('name');
  return new Map(users.map((u) => [String(u._id), u.name]));
}

function toDTO(s: SnapshotDoc, names: Map<string, string>): VersionDTO {
  const person = (id: unknown) => ({ id: String(id), name: names.get(String(id)) ?? 'Someone' });
  return {
    id: String(s._id),
    kind: s.kind,
    label: s.label ?? null,
    createdAt: s.createdAt.toISOString(),
    createdBy: s.createdBy ? person(s.createdBy) : null,
    authors: s.authors.map(person),
    stats: {
      chars: s.stats?.chars ?? 0,
      added: s.stats?.added ?? 0,
      removed: s.stats?.removed ?? 0,
    },
  };
}

/** A version of THIS document. Scoped by documentId, so another document's version id is a 404. */
async function versionOf(res: Response, rawId: unknown, withState = false) {
  const id = objectIdSchema.parse(rawId);
  const query = Snapshot.findOne({ _id: id, documentId: documentOf(res)._id });
  const snapshot = await (withState ? query.select('+state') : query);
  if (!snapshot) throw notFound('Version');
  return snapshot;
}

/** Mounted at /api/documents, next to the document routes. */
export const historyRoutes = Router();

historyRoutes.get('/:id/versions', requireDocumentRole('document:read'), async (_req, res) => {
  const snapshots = await Snapshot.find({ documentId: documentOf(res)._id })
    .sort({ createdAt: -1 })
    .limit(200);
  const names = await namesFor(snapshots);
  res.json({ versions: snapshots.map((s) => toDTO(s, names)) });
});

historyRoutes.get('/:id/versions/:vid', requireDocumentRole('document:read'), async (req, res) => {
  const snapshot = await versionOf(res, req.params.vid, true);
  const names = await namesFor([snapshot]);
  // Base64 keeps the response plain JSON; versions are opened one at a time.
  res.json({ version: toDTO(snapshot, names), state: snapshot.state.toString('base64') });
});

historyRoutes.post('/:id/versions', requireDocumentRole('document:update'), async (req, res) => {
  const input = createVersionSchema.parse(req.body);
  const doc = documentOf(res);
  const collab = getCollab();
  if (!collab) throw new Error('Collaboration server is not running');
  // The live server copy includes edits from the last few seconds that are not saved yet.
  const connection = await collab.openDirectConnection(String(doc._id));
  try {
    if (!connection.document) throw new Error('Document did not load');
    const snapshot = await takeSnapshot(String(doc._id), connection.document, 'manual', {
      createdBy: userIdOf(req),
      label: input.label || null,
    });
    res.status(201).json({ version: toDTO(snapshot, await namesFor([snapshot])) });
  } finally {
    await connection.disconnect();
  }
});

historyRoutes.post(
  '/:id/versions/:vid/restore',
  requireDocumentRole('document:update'),
  async (req, res) => {
    const snapshot = await versionOf(res, req.params.vid, true);
    const user = await User.findById(userIdOf(req)).select('name');
    if (!user) throw notFound('User');
    await restoreVersion(String(documentOf(res)._id), snapshot, {
      id: String(user._id),
      name: user.name,
    });
    res.status(204).end();
  },
);
