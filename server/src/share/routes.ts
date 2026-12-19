import { createHash, randomBytes } from 'node:crypto';
import {
  ROLE_RANK,
  canOnDocument,
  createShareLinkSchema,
  objectIdSchema,
  shareTokenSchema,
  type ShareInviteDTO,
  type ShareLinkDTO,
  type ShareRole,
} from '@atelier/shared';
import { Router } from 'express';
import { userIdOf } from '../auth/requireAuth';
import { revokeCollab } from '../collab/revoke';
import { HttpError, notFound } from '../lib/httpError';
import {
  accessOf,
  activeGuestEntry,
  documentAccessOf,
  requireDocumentRole,
} from '../middleware/requireRole';
import { DocumentModel, type DocumentDoc } from '../models/Document';
import { ShareLink, type ShareLinkDoc } from '../models/ShareLink';
import { Workspace } from '../models/Workspace';

const DAY = 24 * 60 * 60 * 1000;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const toDTO = (link: ShareLinkDoc, doc: DocumentDoc): ShareLinkDTO => ({
  id: link.id as string,
  role: link.role,
  expiresAt: link.expiresAt?.toISOString() ?? null,
  createdAt: link.createdAt.toISOString(),
  joined: doc.guests.filter((g) => g.linkId.equals(link._id)).length,
});

function documentOf(res: Parameters<typeof accessOf>[0]): DocumentDoc {
  const { document } = accessOf(res);
  if (!document) throw new Error('Route is missing requireDocumentRole');
  return document;
}

/** Mounted at /api/documents: managing a document's links (owners only). */
export const documentShareRoutes = Router();

documentShareRoutes.get(
  '/:id/share-links',
  requireDocumentRole('document:share'),
  async (_req, res) => {
    const doc = documentOf(res);
    const links = await ShareLink.find({ documentId: doc._id }).sort({ createdAt: -1 });
    res.json({ links: links.map((l) => toDTO(l, doc)) });
  },
);

documentShareRoutes.post(
  '/:id/share-links',
  requireDocumentRole('document:share'),
  async (req, res) => {
    const doc = documentOf(res);
    const input = createShareLinkSchema.parse(req.body);
    // 256 bits of randomness: guessing a link is not a realistic attack.
    const token = randomBytes(32).toString('base64url');
    const link = await ShareLink.create({
      documentId: doc._id,
      tokenHash: hashToken(token),
      role: input.role,
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * DAY) : null,
      createdBy: userIdOf(req),
    });
    // The only time the raw token leaves the server.
    res.status(201).json({ link: toDTO(link, doc), token });
  },
);

documentShareRoutes.delete(
  '/:id/share-links/:linkId',
  requireDocumentRole('document:share'),
  async (req, res) => {
    const doc = documentOf(res);
    const linkId = objectIdSchema.parse(req.params.linkId);
    const link = await ShareLink.findOneAndDelete({ _id: linkId, documentId: doc._id });
    if (!link) throw notFound('Link');
    // Everyone who joined through this link loses access, and their open editors close now.
    const removed = doc.guests
      .filter((g) => g.linkId.equals(link._id))
      .map((g) => String(g.userId));
    await DocumentModel.updateOne({ _id: doc._id }, { $pull: { guests: { linkId: link._id } } });
    revokeCollab([String(doc._id)], removed);
    res.status(204).end();
  },
);

/** Finds a usable link from its raw token, or explains why it can't be used. */
async function findLink(rawToken: unknown) {
  const parsed = shareTokenSchema.safeParse(rawToken);
  const link = parsed.success
    ? await ShareLink.findOne({ tokenHash: hashToken(parsed.data) })
    : null;
  const doc = link && (await DocumentModel.findById(link.documentId));
  // Malformed, unknown, revoked and deleted-document links all look the same.
  if (!link || !doc)
    throw new HttpError(404, 'link_invalid', 'This link is invalid or was revoked');
  if (link.expiresAt && link.expiresAt.getTime() <= Date.now())
    throw new HttpError(410, 'link_expired', 'This link has expired');
  return { link, doc };
}

/** Mounted at /api/share: what a signed-in person can do with a link they were given. */
export const shareRoutes = Router();

shareRoutes.get('/:token', async (req, res) => {
  const { link, doc } = await findLink(req.params.token);
  const workspace = await Workspace.findById(doc.workspaceId);
  const access = documentAccessOf(doc, workspace, userIdOf(req));
  const body: ShareInviteDTO = {
    documentTitle: doc.title ?? '',
    role: link.role,
    alreadyHasAccess: canOnDocument(access, 'document:read'),
  };
  res.json(body);
});

shareRoutes.post('/:token/accept', async (req, res) => {
  const userId = userIdOf(req);
  const { link, doc } = await findLink(req.params.token);
  const workspace = await Workspace.findById(doc.workspaceId);
  const isMember = !!workspace?.members.some((m) => m.userId.equals(userId));
  const found = doc.guests.find((g) => g.userId.equals(userId));
  const current = activeGuestEntry(doc, userId);
  // Members keep their workspace role; a link never lowers anyone's access.
  const upgrade = !current || ROLE_RANK[link.role as ShareRole] > ROLE_RANK[current.role];
  if (!isMember && upgrade) {
    await DocumentModel.updateOne({ _id: doc._id }, { $pull: { guests: { userId } } });
    await DocumentModel.updateOne(
      { _id: doc._id },
      {
        $push: { guests: { userId, role: link.role, linkId: link._id, expiresAt: link.expiresAt } },
      },
    );
    // WHY check again: the owner may have revoked the link while this request ran. Revoking pulls
    // that link's guests, so an entry pushed after it would point at a deleted link, and nothing
    // in the UI could remove it. Undo the join instead.
    if (!(await ShareLink.exists({ _id: link._id }))) {
      await DocumentModel.updateOne(
        { _id: doc._id },
        { $pull: { guests: { userId, linkId: link._id } } },
      );
      throw new HttpError(404, 'link_invalid', 'This link is invalid or was revoked');
    }
    // If they already had it open at a lower role, reconnect them with the new one.
    if (found) revokeCollab([String(doc._id)], [userId]);
  }
  res.json({ documentId: String(doc._id) });
});
