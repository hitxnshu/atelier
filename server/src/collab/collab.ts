/**
 * Real-time collaboration, powered by Hocuspocus (a Yjs server).
 *
 * HOW CONCURRENT EDITS MERGE: each document is a Yjs CRDT (conflict-free replicated data type).
 * Every character or block a client inserts gets a unique id: (client id, counter). An insert
 * records the ids of its neighbours ("after X, before Y") instead of a position number, so it
 * stays meaningful even if other people edited in between. When two inserts claim the same spot,
 * every replica breaks the tie the same way (by client id). Deletes only mark items as removed.
 * So any replica that has received the same set of updates, in any order, ends in the same state.
 *
 * The server is just another replica. It never parses or rewrites content. It checks who may
 * connect, relays updates between clients, and saves the merged binary state to MongoDB.
 */
import {
  canOnDocument,
  presenceUserFor,
  objectIdSchema,
  type PresenceUser,
  type Role,
} from '@atelier/shared';
import { Database } from '@hocuspocus/extension-database';
import { Redis as RedisSync } from '@hocuspocus/extension-redis';
import IORedis from 'ioredis';
import { maybeAutoSnapshot, recordChange } from '../history/snapshots';
import { Hocuspocus } from '@hocuspocus/server';
import { z } from 'zod';
import { verifyAccess } from '../auth/tokens';
import { env } from '../config/env';
import { INSTANCE_ID } from '../lib/instance';
import { logger } from '../lib/logger';
import { documentAccessOf } from '../middleware/requireRole';
import { DocumentModel } from '../models/Document';
import { User } from '../models/User';
import { Workspace } from '../models/Workspace';

export interface CollabContext {
  userId: string;
  role: Role;
  guest: boolean;
  user: PresenceUser;
}

/** Thrown to refuse a connection. The client only learns "permission denied". */
const deny = (reason: string) => new Error(reason);

async function authenticate(token: string, documentName: string): Promise<CollabContext> {
  // The access token is the same 15-minute JWT the REST API uses.
  let userId: string;
  try {
    userId = verifyAccess(token);
  } catch {
    throw deny('invalid token');
  }
  if (!objectIdSchema.safeParse(documentName).success) throw deny('bad document id');
  const [doc, user] = await Promise.all([
    DocumentModel.findById(documentName),
    User.findById(userId),
  ]);
  const workspace = doc && (await Workspace.findById(doc.workspaceId));
  // Same rule as REST: workspace role or share-link (guest) role, whichever is stronger.
  const access = doc && user ? documentAccessOf(doc, workspace, userId) : null;
  // A missing document and a non-member look the same, so ids cannot be probed.
  if (!user || !access || !canOnDocument(access, 'document:read')) throw deny('no access');
  return {
    userId,
    ...access,
    user: presenceUserFor(userId, user.name),
  };
}

/**
 * The only awareness (presence) fields we pass on. Clients send their cursor; everything else
 * is dropped, and `user` is always overwritten from the server-side context.
 */
// A Yjs relative position as JSON: a few small ids. Bounded, because every update is relayed
// to every collaborator; anyone who can read could otherwise broadcast megabytes per keystroke.
const relativePosition = z.unknown().refine((v) => JSON.stringify(v ?? null).length <= 512);
const awarenessStateSchema = z.object({
  cursor: z.object({ anchor: relativePosition, head: relativePosition }).nullable().optional(),
});

const log = logger.child({ module: 'collab' });

/**
 * WHY the Redis extension (when COLLAB_REDIS is on): with several server instances, two people in
 * one document can be connected to different instances. The extension relays every Yjs update,
 * presence change and stateless message between instances through Redis pub/sub, so each
 * instance's copy stays merged, exactly as if they were two more Yjs replicas.
 *
 * WHY its lock: it runs first (priority 1000) and takes a Redlock lock before each save. The
 * instance that loses throws SkipFurtherHooksError, so our Database store below (and the version
 * snapshot in it) runs on one instance only, instead of every instance writing the same state.
 */
function redisSync(identifier: string) {
  return new RedisSync({
    createClient: () => new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null }),
    prefix: 'atelier:collab',
    identifier,
  });
}

export function createCollab(
  options: {
    debounce?: number;
    maxDebounce?: number;
    /** Tests run two instances in one process, so they choose this per instance. */
    redisSync?: boolean;
    identifier?: string;
  } = {},
) {
  const syncAcrossInstances = options.redisSync ?? env.COLLAB_REDIS;
  return new Hocuspocus<CollabContext>({
    quiet: true,
    // Save 2s after the last change, but at least every 10s while people keep typing.
    debounce: options.debounce ?? 2000,
    maxDebounce: options.maxDebounce ?? 10_000,
    timeout: 30_000,
    async onAuthenticate({ token, documentName, connectionConfig }) {
      let context: CollabContext;
      try {
        context = await authenticate(token, documentName);
      } catch (err) {
        // The reason only, never the token.
        log.info({ documentName, reason: (err as Error).message }, 'collab connect refused');
        throw err;
      }
      // Enforced by Hocuspocus itself: updates from a read-only connection are refused before
      // they touch the document, whatever the client's UI allows.
      connectionConfig.readOnly = !canOnDocument(context, 'document:update');
      log.info(
        { documentName, userId: context.userId, readOnly: connectionConfig.readOnly },
        'collab connected',
      );
      return context;
    },
    async onDisconnect({ documentName, context }) {
      log.info(
        { documentName, userId: (context as CollabContext | undefined)?.userId },
        'collab disconnected',
      );
    },
    /**
     * WHY presence is stamped here: awareness is free-form data relayed between clients, so a
     * modified client could show itself as someone else, or move or erase other people's
     * cursors. The server replaces `user` with the authenticated identity and drops changes to
     * presence entries that belong to another connection.
     */
    // "Who changed what": remember whose edits land between versions (history/snapshots.ts).
    async onChange({ documentName, context }) {
      recordChange(documentName, context?.userId);
    },
    async beforeHandleAwareness({ context, states, removedClients, document, connection }) {
      if (!context || !connection) return; // server-internal update
      const mine = document.getClients(connection);
      const others = new Set<number>();
      for (const c of document.getConnections())
        if (c !== connection) for (const id of document.getClients(c)) others.add(id);
      for (const [clientId, state] of states) {
        const parsed = awarenessStateSchema.safeParse(state);
        if ((others.has(clientId) && !mine.has(clientId)) || !parsed.success) {
          states.delete(clientId);
          continue;
        }
        states.set(clientId, { ...parsed.data, user: context.user });
      }
      for (const clientId of removedClients)
        if (others.has(clientId) && !mine.has(clientId)) removedClients.delete(clientId);
    },
    extensions: [
      ...(syncAcrossInstances ? [redisSync(options.identifier ?? INSTANCE_ID)] : []),
      new Database({
        fetch: async ({ documentName }) => {
          const doc = await DocumentModel.findById(documentName).select('+ydocState');
          return doc?.ydocState ? new Uint8Array(doc.ydocState) : null;
        },
        store: async ({ documentName, state, document }) => {
          const started = Date.now();
          // updateOne also bumps updatedAt, so document lists show the latest edit.
          await DocumentModel.updateOne({ _id: documentName }, { ydocState: Buffer.from(state) });
          await maybeAutoSnapshot(documentName, document);
          log.debug({ documentName, bytes: state.length, ms: Date.now() - started }, 'stored');
        },
      }),
    ],
  });
}

/**
 * Saves every open document now, then unloads it. Called on shutdown before Mongo closes,
 * so a restart never loses the last 10 seconds of typing.
 */
export async function flushCollab(collab: Hocuspocus<CollabContext>): Promise<void> {
  collab.isShuttingDown = true;
  await new Promise<void>((resolve) => {
    collab.configuration.extensions.push({
      afterUnloadDocument: async ({ instance }) => {
        if (instance.getDocumentsCount() === 0) resolve();
      },
    });
    if (collab.getDocumentsCount() === 0) resolve();
    collab.retryFailedStores();
    collab.closeConnections();
    collab.flushPendingStores();
  });
  logger.info('collab documents saved');
}
