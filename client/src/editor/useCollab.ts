import { HocuspocusProvider } from '@hocuspocus/provider';
import { useEffect, useState } from 'react';
import * as Y from 'yjs';
import { freshToken } from '../api/client';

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
 */
export function useCollab(documentId: string) {
  const [collab, setCollab] = useState<Collab | null>(null);
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'disconnected'>(
    'connecting',
  );
  const [everConnected, setEverConnected] = useState(false);
  const [denied, setDenied] = useState(false);
  const [unsynced, setUnsynced] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    // Created in an effect (not during render) so React's double-run in dev cannot leak a socket.
    const ydoc = new Y.Doc();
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
      onAuthenticationFailed: () => setDenied(true),
      onUnsyncedChanges: ({ number }) => setUnsynced(number),
    });
    // The provider is an outside connection owned by this effect, so the effect is the right
    // place to publish it. Creating it during render would leak a socket in React's dev re-runs.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollab({ ydoc, provider });
    return () => {
      provider.destroy();
      ydoc.destroy();
    };
  }, [documentId]);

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

  // Warn before closing the tab while edits have not reached the server yet.
  useEffect(() => {
    if (!unsynced) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [unsynced]);

  const status: CollabStatus = denied
    ? 'denied'
    : !online
      ? 'offline'
      : connection === 'connected'
        ? 'connected'
        : everConnected
          ? 'reconnecting'
          : 'connecting';
  return { collab, status, saving: unsynced > 0 };
}
