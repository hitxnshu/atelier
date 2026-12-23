import { ACCESS_CHANGED_SIGNAL, type PresenceUser } from '@atelier/shared';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { useEffect, useState } from 'react';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { freshToken } from '../api/client';
import { localCopyName } from './localCopies';

export type CollabStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline' | 'denied';

const COLLAB_URL =
  import.meta.env.VITE_COLLAB_URL ??
  `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/collab`;

export interface Collab {
  ydoc: Y.Doc;
  provider: HocuspocusProvider;
}

/**
 * Opens one shared Yjs document for this page.
 *
 * WHY offline editing works: edits always apply to the local Y.Doc first, so typing never waits
 * for the network. The provider sends them when it can. After a disconnect it re-syncs by
 * exchanging "what I have" summaries, so each side receives only what it is missing, and Yjs
 * merges the two histories (see server/src/collab/collab.ts).
 *
 * WHY IndexedDB too (y-indexeddb): without it, offline edits lived only in the tab's memory, and
 * a reload or closed tab while offline lost them. Now every change is also written to this
 * browser's IndexedDB at once. On the next open, the local copy loads into the same Y.Doc and Yjs
 * merges it with the server's copy, exactly like any other offline edit.
 */
export function useCollab(documentId: string, userId: string) {
  const [collab, setCollab] = useState<Collab | null>(null);
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'disconnected'>(
    'connecting',
  );
  const [everConnected, setEverConnected] = useState(false);
  const [denied, setDenied] = useState(false);
  const [unsynced, setUnsynced] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  // What the server says this connection may do. It can change while the page is open, for
  // example when an owner changes this person's role.
  const [scope, setScope] = useState<'read-write' | 'readonly' | null>(null);
  const [people, setPeople] = useState<PresenceUser[]>([]);
  // True once this browser's copy has loaded, so offline edits are safe across reloads.
  const [localCopy, setLocalCopy] = useState(false);
  // True once the server's copy has arrived, so text missing after that was really deleted.
  const [synced, setSynced] = useState(false);

  useEffect(() => {
    // Created in an effect (not during render) so React's double-run in dev cannot leak a socket.
    const ydoc = new Y.Doc();
    const local = new IndexeddbPersistence(localCopyName(userId, documentId), ydoc);
    void local.whenSynced.then(() => setLocalCopy(true));
    const provider = new HocuspocusProvider({
      url: COLLAB_URL,
      name: documentId,
      document: ydoc,
      // A function, so every reconnect (even hours later) sends a token that is still valid.
      token: freshToken,
      onStatus: ({ status }) => {
        setConnection(status);
        if (status === 'connected') setEverConnected(true);
      },
      onAuthenticated: ({ scope: granted }) => {
        setDenied(false);
        setScope(granted);
      },
      onAuthenticationFailed: ({ reason }) => {
        setDenied(true);
        // No access any more: don't leave the document's text in this browser. A token problem
        // (say the refresh failed while the server was waking up) is not that: the copy may
        // hold offline edits, so it stays.
        if (reason !== 'invalid-token') void local.clearData();
      },
      onSynced: ({ state }) => state && setSynced(true),
      onUnsyncedChanges: ({ number }) => setUnsynced(number),
      // The server says our access changed: reconnect now, so it can decide afresh (refuse us,
      // or let us back in with the new role) instead of us typing into a closing connection.
      onStateless: ({ payload }) => {
        if (payload !== ACCESS_CHANGED_SIGNAL) return;
        // What the provider does for a socket that will not close (its "forced" close): drop
        // this socket and handle it as closed, so it reconnects after its usual delay.
        // Not disconnect(): that also turns off reconnecting.
        const socket = provider.configuration.websocketProvider;
        socket.webSocket?.close();
        socket.onClose({
          event: new CloseEvent('close', { code: 4003, reason: 'Access changed' }),
        });
        provider.onClose(); // forget the old sync and other people's presence
      },
    });
    // The provider is an outside connection owned by this effect, so the effect is the right
    // place to publish it. Creating it during render would leak a socket in React's dev re-runs.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollab({ ydoc, provider });

    // Everyone with this document open, once each (one person may have several tabs).
    // The server stamps `user` on every presence entry, so names here cannot be spoofed.
    const awareness = provider.awareness;
    const updatePeople = () => {
      const seen = new Map<string, PresenceUser>();
      for (const [clientId, state] of awareness?.getStates() ?? []) {
        const user = (state as { user?: PresenceUser }).user;
        if (clientId !== ydoc.clientID && user?.id) seen.set(user.id, user);
      }
      setPeople([...seen.values()]);
    };
    // WHY deferred: the caret extension sets our own awareness while TipTap builds the editor,
    // which is during React's render. Updating state then would trip React's render-phase check.
    let live = true;
    const onChange = () => queueMicrotask(() => live && updatePeople());
    awareness?.on('change', onChange);
    return () => {
      live = false;
      awareness?.off('change', onChange);
      provider.destroy();
      void local.destroy();
      ydoc.destroy();
    };
  }, [documentId, userId]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    addEventListener('online', up);
    addEventListener('offline', down);
    return () => {
      removeEventListener('online', up);
      removeEventListener('offline', down);
    };
  }, []);

  // Warn before closing the tab while edits have not reached the server yet, unless they are
  // safe in this browser's copy.
  useEffect(() => {
    if (!unsynced || localCopy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [unsynced, localCopy]);

  const status: CollabStatus = denied
    ? 'denied'
    : !online
      ? 'offline'
      : connection === 'connected'
        ? 'connected'
        : everConnected
          ? 'reconnecting'
          : 'connecting';
  return { collab, status, saving: unsynced > 0, scope, people, localCopy, synced };
}
