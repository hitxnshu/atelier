import { ShareLink } from './ShareLink';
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
}
