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
import { maybeAutoSnapshot, recordChange } from '../history/snapshots';
import { Hocuspocus } from '@hocuspocus/server';
import { z } from 'zod';
import { verifyAccess } from '../auth/tokens';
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

export function createCollab(options: { debounce?: number; maxDebounce?: number } = {}) {
  return new Hocuspocus<CollabContext>({
    quiet: true,
    // Save 2s after the last change, but at least every 10s while people keep typing.
    debounce: options.debounce ?? 2000,
    maxDebounce: options.maxDebounce ?? 10_000,
    timeout: 30_000,
    async onAuthenticate({ token, documentName, connectionConfig }) {
      const context = await authenticate(token, documentName);
      // Enforced by Hocuspocus itself: updates from a read-only connection are refused before
      // they touch the document, whatever the client's UI allows.
      connectionConfig.readOnly = !canOnDocument(context, 'document:update');
      return context;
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
      new Database({
        fetch: async ({ documentName }) => {
          const doc = await DocumentModel.findById(documentName).select('+ydocState');
          return doc?.ydocState ? new Uint8Array(doc.ydocState) : null;
        },
        store: async ({ documentName, state, document }) => {
          // updateOne also bumps updatedAt, so document lists show the latest edit.
          await DocumentModel.updateOne({ _id: documentName }, { ydocState: Buffer.from(state) });
          await maybeAutoSnapshot(documentName, document);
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
