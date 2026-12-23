import { AiUsage } from './AiUsage';
import { Comment } from './Comment';
import { Notification } from './Notification';
import { ShareLink } from './ShareLink';
import { Snapshot } from './Snapshot';
import { User } from './User';

/**
 * Brings indexes in line with the schemas at startup.
 * WHY syncIndexes for ShareLink: a Day 1 placeholder schema had a unique `token` index. New links
 * have no `token`, so the second link would hit a duplicate-key error on null. syncIndexes drops
 * indexes the schema no longer declares. Mongo keeps all data; only the stale index goes.
 */
export async function migrateIndexes(): Promise<void> {
  await User.init(); // wait for the unique email index before accepting signups
  await ShareLink.syncIndexes();
  // The Day 1 placeholder Snapshot had a plain documentId index; history queries use a compound one.
  await Snapshot.syncIndexes();
  await Promise.all([Comment.syncIndexes(), Notification.syncIndexes(), AiUsage.syncIndexes()]);
}
