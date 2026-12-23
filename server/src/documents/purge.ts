import type { Types } from 'mongoose';
import { Comment } from '../models/Comment';
import { Notification } from '../models/Notification';
import { ShareLink } from '../models/ShareLink';
import { Snapshot } from '../models/Snapshot';

/**
 * Everything that belongs to these documents. WHY: deleting a document should really delete
 * it, and old versions hold its full text. Nothing here was readable once the document was
 * gone (every route checks the document first), but it was still stored.
 */
export async function purgeDocuments(ids: (string | Types.ObjectId)[]): Promise<void> {
  if (!ids.length) return;
  const filter = { documentId: { $in: ids } };
  await Promise.all([
    ShareLink.deleteMany(filter),
    Snapshot.deleteMany(filter),
    Comment.deleteMany(filter),
    Notification.deleteMany(filter),
  ]);
}
