/**
 * Instant revocation. When someone's access to a document changes (removed from the workspace,
 * role changed, share link revoked, document deleted), their open editor connections are closed.
 *
 * WHY close the socket instead of just updating a flag: the provider reconnects at once, and the
 * reconnect runs onAuthenticate again with fresh data. So the person is either refused (no
 * access any more) or comes back with their new role (for example read-only). One code path
 * decides access, whether connecting for the first time or after a change.
 */
import type { Hocuspocus } from '@hocuspocus/server';
import { logger } from '../lib/logger';
import type { CollabContext } from './collab';

/** WebSocket close code meaning "your access changed, reconnect to find out". */
export const ACCESS_CHANGED = { code: 4003, reason: 'Access changed' };

let instance: Hocuspocus<CollabContext> | null = null;

/** Called once at startup (and by tests) so REST routes can reach open connections. */
export function registerCollab(collab: Hocuspocus<CollabContext> | null) {
  instance = collab;
}

/**
 * Closes open connections to the given documents. With `userIds`, only those people's
 * connections; without, everyone's (for a deleted document or workspace).
 *
 * Shortcut until Day 5: this only reaches connections on this server instance. With several
 * instances, the request will travel over Redis pub/sub.
 */
export function revokeCollab(documentIds: string[], userIds?: string[]): number {
  if (!instance) return 0;
  let closed = 0;
  for (const id of documentIds) {
    const doc = instance.documents.get(id);
    if (!doc) continue;
    for (const connection of doc.getConnections()) {
      const context = connection.context as CollabContext | undefined;
      if (userIds && (!context || !userIds.includes(context.userId))) continue;
      connection.webSocket.close(ACCESS_CHANGED.code, ACCESS_CHANGED.reason);
      closed++;
    }
  }
  if (closed) logger.info({ closed, documents: documentIds.length }, 'collab access revoked');
  return closed;
}
