/**
 * Instant revocation. When someone's access to a document changes (removed from the workspace,
 * role changed, share link revoked, document deleted), their open editor connections are closed.
 *
 * WHY close the socket instead of just updating a flag: the provider reconnects at once, and the
 * reconnect runs onAuthenticate again with fresh data. So the person is either refused (no
 * access any more) or comes back with their new role (for example read-only). One code path
 * decides access, whether connecting for the first time or after a change.
 *
 * WHY terminate after closing: on Render, the proxy in front of the server did not pass our close
 * frame on, so the browser only noticed when keep-alive pings failed, about 17 seconds later.
 * Dropping the TCP connection shortly after the close frame forces the proxy to drop the client.
 *
 * WHY Redis pub/sub: with several server processes (Day 5), the REST request that changes access
 * can reach a different process from the one holding the person's WebSocket. Every process
 * subscribes and closes its own matching sockets.
 */
import { randomUUID } from 'node:crypto';
import { ACCESS_CHANGED_SIGNAL } from '@atelier/shared';
import type { Hocuspocus } from '@hocuspocus/server';
import { z } from 'zod';
import { logger } from '../lib/logger';
import { redis } from '../lib/redis';
import type { CollabContext } from './collab';

/** WebSocket close code meaning "your access changed, reconnect to find out". */
export const ACCESS_CHANGED = { code: 4003, reason: 'Access changed' };
export const REVOKE_CHANNEL = 'collab:revoke';
/** How long a closed socket may wait for the browser's close reply before it is dropped. */
export const CLOSE_GRACE_MS = 500;

/** Identifies this process, so it skips its own messages (it already closed its sockets). */
const INSTANCE_ID = randomUUID();

const revokeMessageSchema = z.object({
  from: z.string().max(64),
  documentIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(10_000),
  userIds: z
    .array(z.string().regex(/^[a-f\d]{24}$/i))
    .max(10_000)
    .optional(),
});
type RevokeMessage = z.infer<typeof revokeMessageSchema>;

let instance: Hocuspocus<CollabContext> | null = null;

/** Called once at startup (and by tests) so REST routes can reach open connections. */
export function registerCollab(collab: Hocuspocus<CollabContext> | null) {
  instance = collab;
}

/** Closes matching connections held by this process. Returns how many were closed. */
function closeLocal(documentIds: string[], userIds?: string[]): number {
  if (!instance) return 0;
  let closed = 0;
  for (const id of documentIds) {
    const doc = instance.documents.get(id);
    if (!doc) continue;
    for (const connection of doc.getConnections()) {
      const context = connection.context as CollabContext | undefined;
      if (userIds && (!context || !userIds.includes(context.userId))) continue;
      const socket = connection.webSocket;
      // Tells the browser to reconnect now, even if a proxy delays the close below.
      connection.sendStateless(ACCESS_CHANGED_SIGNAL);
      socket.close(ACCESS_CHANGED.code, ACCESS_CHANGED.reason);
      // Our sockets come from the ws package (socket.ts), which can drop the connection outright.
      if ('terminate' in socket && typeof socket.terminate === 'function') {
        const drop = socket.terminate.bind(socket) as () => void;
        setTimeout(drop, CLOSE_GRACE_MS).unref();
      }
      closed++;
    }
  }
  if (closed) logger.info({ closed, documents: documentIds.length }, 'collab access revoked');
  return closed;
}

/**
 * Closes open connections to the given documents, on every server process. With `userIds`,
 * only those people's connections; without, everyone's (for a deleted document or workspace).
 * Returns how many this process closed; the others close theirs when the message arrives.
 */
export function revokeCollab(documentIds: string[], userIds?: string[]): number {
  if (documentIds.length === 0) return 0;
  const closed = closeLocal(documentIds, userIds);
  const message: RevokeMessage = { from: INSTANCE_ID, documentIds, userIds };
  if (redis.isReady) {
    redis
      .publish(REVOKE_CHANNEL, JSON.stringify(message))
      .catch((err: unknown) => logger.error({ err }, 'revoke publish failed'));
  }
  return closed;
}

/** Applies a revoke message from another process. Exported for tests. */
export function handleRevokeMessage(raw: string): number {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return 0;
  }
  const parsed = revokeMessageSchema.safeParse(data);
  if (!parsed.success || parsed.data.from === INSTANCE_ID) return 0;
  return closeLocal(parsed.data.documentIds, parsed.data.userIds);
}

/**
 * Subscribes this process to revocations from the others. A subscribed Redis connection can do
 * nothing else, hence a dedicated duplicate. Returns a function that unsubscribes and closes it.
 */
export async function startRevokeBus(): Promise<() => Promise<void>> {
  const sub = redis.duplicate();
  sub.on('error', (err: Error) => logger.error({ err }, 'revoke bus redis error'));
  await sub.connect();
  await sub.subscribe(REVOKE_CHANNEL, (raw) => void handleRevokeMessage(raw));
  return async () => {
    await sub.unsubscribe(REVOKE_CHANNEL).catch(() => undefined);
    await sub.close();
  };
}
