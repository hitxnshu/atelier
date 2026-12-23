import {
  COMMENTS_CHANGED_SIGNAL,
  canOnDocument,
  createCommentSchema,
  objectIdSchema,
  updateCommentSchema,
  type CommentDTO,
  type DocumentAccess,
  type PersonDTO,
} from '@atelier/shared';
import { Router, type Response } from 'express';
import { userIdOf } from '../auth/requireAuth';
import { signalDocument } from '../collab/revoke';
import { conflict, forbidden, notFound } from '../lib/httpError';
import {
  accessOf,
  activeGuestEntry,
  documentAccessOf,
  requireDocumentRole,
} from '../middleware/requireRole';
import { Comment, type CommentDoc } from '../models/Comment';
import { DocumentModel, type DocumentDoc } from '../models/Document';
import { Notification } from '../models/Notification';
import { User } from '../models/User';
import { Workspace } from '../models/Workspace';

function documentOf(res: Response): DocumentDoc {
  const { document } = accessOf(res);
  if (!document) throw new Error('Route is missing requireDocumentRole');
  return document;
}

/** Everyone who can read this document right now: workspace members and active guests. */
async function readerIds(doc: DocumentDoc): Promise<Set<string>> {
  const workspace = await Workspace.findById(doc.workspaceId);
  const ids = new Set<string>(workspace?.members.map((m) => String(m.userId)) ?? []);
  for (const g of doc.guests)
    if (activeGuestEntry(doc, String(g.userId))) ids.add(String(g.userId));
  return ids;
}

async function people(ids: Iterable<unknown>): Promise<Map<string, string>> {
  const users = await User.find({ _id: { $in: [...new Set([...ids].map(String))] } }).select(
    'name',
  );
  return new Map(users.map((u) => [String(u._id), u.name]));
}

function toDTO(c: CommentDoc, names: Map<string, string>): CommentDTO {
  const person = (id: unknown): PersonDTO => ({
    id: String(id),
    name: names.get(String(id)) ?? 'Someone',
  });
  return {
    id: String(c._id),
    documentId: String(c.documentId),
    parentId: c.parentId ? String(c.parentId) : null,
    author: person(c.authorId),
    text: c.text,
    mentions: c.mentions.map(person),
    anchor: (c.anchor as CommentDTO['anchor']) ?? null,
    quote: c.quote ?? null,
    resolvedAt: c.resolvedAt?.toISOString() ?? null,
    editedAt: c.editedAt?.toISOString() ?? null,
    createdAt: c.createdAt.toISOString(),
  };
}

/** Open editors refetch comments when this arrives. Sends no content, only "something changed". */
function announce(documentId: string) {
  signalDocument(documentId, COMMENTS_CHANGED_SIGNAL);
}

/** Mounted at /api/documents. */
export const documentCommentRoutes = Router();

documentCommentRoutes.get(
  '/:id/comments',
  requireDocumentRole('document:read'),
  async (_req, res) => {
    // Shortcut: no paging. The newest 1,000 is far more than a document's margin can show.
    const comments = (
      await Comment.find({ documentId: documentOf(res)._id })
        .sort({ createdAt: -1 })
        .limit(1000)
    ).reverse();
    const names = await people(comments.flatMap((c) => [c.authorId, ...c.mentions]));
    res.json({ comments: comments.map((c) => toDTO(c, names)) });
  },
);

/** For the @ picker: who could be mentioned here. Names only, never emails. */
documentCommentRoutes.get(
  '/:id/people',
  requireDocumentRole('document:read'),
  async (_req, res) => {
    const names = await people(await readerIds(documentOf(res)));
    const list: PersonDTO[] = [...names].map(([id, name]) => ({ id, name }));
    list.sort((a, b) => a.name.localeCompare(b.name));
    res.json({ people: list });
  },
);

documentCommentRoutes.post(
  '/:id/comments',
  requireDocumentRole('document:comment'),
  async (req, res) => {
    const input = createCommentSchema.parse(req.body);
    const doc = documentOf(res);
    const me = userIdOf(req);
    let parent: CommentDoc | null = null;
    if (input.parentId) {
      parent = await Comment.findOne({ _id: input.parentId, documentId: doc._id });
      if (!parent) throw notFound('Comment');
      // One level of replies: replying to a reply joins the same thread.
      if (parent.parentId) parent = await Comment.findById(parent.parentId);
      if (!parent) throw notFound('Comment');
      // A resolved thread is closed; the UI hides Reply, and the server holds the same line.
      if (parent.resolvedAt) throw conflict('This thread is resolved. Reopen it to reply.');
    }
    // WHY filter mentions on the server: the list comes from the client. Only people who can
    // read this document may be notified, so a mention can't leak a document's existence or
    // its text to anyone else. Never yourself.
    const readers = await readerIds(doc);
    const mentions = [...new Set(input.mentions)].filter((id) => id !== me && readers.has(id));
    const comment = await Comment.create({
      documentId: doc._id,
      authorId: me,
      text: input.text,
      mentions,
      parentId: parent?._id ?? null,
      anchor: parent ? null : (input.anchor ?? null),
      quote: parent ? null : (input.quote ?? null),
    });
    const notify = new Map<string, 'mention' | 'reply'>();
    for (const id of mentions) notify.set(id, 'mention');
    const parentAuthor = parent ? String(parent.authorId) : null;
    if (
      parentAuthor &&
      parentAuthor !== me &&
      readers.has(parentAuthor) &&
      !notify.has(parentAuthor)
    )
      notify.set(parentAuthor, 'reply');
    if (notify.size)
      await Notification.insertMany(
        [...notify].map(([userId, type]) => ({
          userId,
          type,
          refId: comment._id,
          documentId: doc._id,
          actorId: me,
        })),
      );
    announce(String(doc._id));
    res.status(201).json({ comment: toDTO(comment, await people([me, ...mentions])) });
  },
);

/** The comment and the caller's access to its document. Hidden (404) without read access. */
async function commentWithAccess(
  rawId: unknown,
  userId: string,
): Promise<{ comment: CommentDoc; access: DocumentAccess }> {
  const comment = await Comment.findById(objectIdSchema.parse(rawId));
  const doc = comment && (await DocumentModel.findById(comment.documentId));
  const workspace = doc && (await Workspace.findById(doc.workspaceId));
  const access = doc ? documentAccessOf(doc, workspace, userId) : null;
  if (!comment || !access || !canOnDocument(access, 'document:read')) throw notFound('Comment');
  return { comment, access };
}

/** Mounted at /api/comments. */
export const commentRoutes = Router();

commentRoutes.patch('/:cid', async (req, res) => {
  const me = userIdOf(req);
  const input = updateCommentSchema.parse(req.body);
  const { comment, access } = await commentWithAccess(req.params.cid, me);
  const isAuthor = comment.authorId.equals(me) && canOnDocument(access, 'document:comment');
  // Only the author edits their words. Resolving is also open to anyone who can edit the document.
  if (input.text !== undefined) {
    if (!isAuthor) throw forbidden();
    comment.text = input.text;
    comment.editedAt = new Date();
  }
  if (input.resolved !== undefined) {
    if (!isAuthor && !canOnDocument(access, 'document:update')) throw forbidden();
    if (comment.parentId) throw forbidden(); // threads are resolved as a whole
    comment.resolvedAt = input.resolved ? new Date() : null;
  }
  await comment.save();
  announce(String(comment.documentId));
  const names = await people([comment.authorId, ...comment.mentions]);
  res.json({ comment: toDTO(comment, names) });
});

commentRoutes.delete('/:cid', async (req, res) => {
  const me = userIdOf(req);
  const { comment, access } = await commentWithAccess(req.params.cid, me);
  // The author while they may still comment, or the owner (moderation). Editors can resolve
  // but not delete others' words.
  const isOwner = access.role === 'owner';
  const isAuthor = comment.authorId.equals(me) && canOnDocument(access, 'document:comment');
  if (!isAuthor && !isOwner) throw forbidden();
  const replies = await Comment.find({ parentId: comment._id }).select('_id authorId');
  // Deleting a thread deletes its replies, so only the owner may remove other people's replies.
  if (!isOwner && replies.some((r) => !r.authorId.equals(me)))
    throw conflict('Others have replied to this thread. Resolve it instead.');
  const ids = [comment._id, ...replies.map((r) => r._id)];
  await Comment.deleteMany({ _id: { $in: ids } });
  await Notification.deleteMany({ refId: { $in: ids } });
  announce(String(comment.documentId));
  res.status(204).end();
});
