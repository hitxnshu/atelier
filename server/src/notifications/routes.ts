import { canOnDocument, markNotificationsReadSchema, type NotificationDTO } from '@atelier/shared';
import { Router } from 'express';
import { userIdOf } from '../auth/requireAuth';
import { documentAccessOf } from '../middleware/requireRole';
import { Comment } from '../models/Comment';
import { DocumentModel } from '../models/Document';
import { Notification } from '../models/Notification';
import { User } from '../models/User';
import { Workspace } from '../models/Workspace';

const EXCERPT = 120;

/** Mounted at /api/notifications. Every query is filtered by the caller's own userId. */
export const notificationRoutes = Router();

notificationRoutes.get('/', async (req, res) => {
  const me = userIdOf(req);
  const list = await Notification.find({ userId: me }).sort({ createdAt: -1 }).limit(50);
  const docs = await DocumentModel.find({ _id: { $in: list.map((n) => n.documentId) } });
  const workspaces = await Workspace.find({ _id: { $in: docs.map((d) => d.workspaceId) } });
  // WHY check access again: a notification shows a document's title and comment text. If the
  // person has since lost access (removed, link revoked), they must not keep reading it here.
  const readable = new Map(
    docs
      .filter((d) => {
        const ws = workspaces.find((w) => w._id.equals(d.workspaceId)) ?? null;
        return canOnDocument(documentAccessOf(d, ws, me), 'document:read');
      })
      .map((d) => [String(d._id), d]),
  );
  const visible = list.filter((n) => readable.has(String(n.documentId)));
  const comments = await Comment.find({ _id: { $in: visible.map((n) => n.refId) } }).select('text');
  const actors = await User.find({ _id: { $in: visible.map((n) => n.actorId) } }).select('name');
  const notifications: NotificationDTO[] = visible.flatMap((n) => {
    const comment = comments.find((c) => c._id.equals(n.refId));
    if (!comment) return [];
    return [
      {
        id: String(n._id),
        type: n.type,
        documentId: String(n.documentId),
        documentTitle: readable.get(String(n.documentId))?.title || 'Untitled',
        commentId: String(n.refId),
        actor: {
          id: String(n.actorId),
          name: actors.find((a) => a._id.equals(n.actorId))?.name ?? 'Someone',
        },
        excerpt: comment.text.slice(0, EXCERPT),
        createdAt: n.createdAt.toISOString(),
        readAt: n.readAt?.toISOString() ?? null,
      },
    ];
  });
  // The badge counts what the list can show, so it never points at something hidden.
  const unread = notifications.filter((n) => !n.readAt).length;
  res.json({ notifications, unread });
});

notificationRoutes.post('/read', async (req, res) => {
  const me = userIdOf(req);
  const input = markNotificationsReadSchema.parse(req.body);
  const filter = 'ids' in input ? { userId: me, _id: { $in: input.ids } } : { userId: me };
  await Notification.updateMany({ ...filter, readAt: null }, { readAt: new Date() });
  res.status(204).end();
});
