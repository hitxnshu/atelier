import { presenceUserFor } from '@atelier/shared';
import * as Y from 'yjs';
import type { CollabContext } from '../collab/collab';
import { getCollab } from '../collab/registry';
import type { SnapshotDoc } from '../models/Snapshot';
import { FRAGMENT, docFromState, takeSnapshot } from './snapshots';

/**
 * Restores a version as a NEW change.
 *
 * WHY not just load the old state: Yjs merges, it never goes back. Applying an old update to the
 * live document would change nothing, because the live document already contains it. Instead,
 * inside one transaction on the server's live copy, we delete the current content and insert
 * copies of the old content. That is an ordinary edit, so:
 * - every open editor receives it at once and updates live;
 * - it is saved and versioned like any edit;
 * - edits made offline elsewhere still merge on top when they arrive.
 *
 * A "restore" version of the current content is saved first, so a restore can itself be undone.
 */
export async function restoreVersion(
  documentId: string,
  snapshot: SnapshotDoc,
  user: { id: string; name: string },
): Promise<void> {
  const collab = getCollab();
  if (!collab) throw new Error('Collaboration server is not running');
  const context: CollabContext = {
    userId: user.id,
    role: 'editor',
    guest: false,
    user: presenceUserFor(user.id, user.name),
  };
  // A direct connection loads the document if nobody has it open, and saves it when closed.
  const connection = await collab.openDirectConnection(documentId, context);
  try {
    const live = connection.document;
    if (!live) throw new Error('Document did not load');
    await takeSnapshot(documentId, live, 'restore', { createdBy: user.id });
    const old = docFromState(new Uint8Array(snapshot.state));
    await connection.transact((doc) => {
      const target = doc.getXmlFragment(FRAGMENT);
      target.delete(0, target.length);
      // clone() makes fresh Yjs items with the same content; items can't belong to two docs.
      target.insert(
        0,
        old
          .getXmlFragment(FRAGMENT)
          .toArray()
          // TipTap never creates XmlHooks; filtering them keeps the types honest.
          .filter((node): node is Y.XmlElement | Y.XmlText => !(node instanceof Y.XmlHook))
          .map((node) => node.clone()),
      );
    });
    old.destroy();
  } finally {
    await connection.disconnect();
  }
}
