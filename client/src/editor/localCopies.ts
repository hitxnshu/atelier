/**
 * Copies of documents kept in this browser (IndexedDB) so offline edits survive a reload.
 * One database per person and document: `atelier:<userId>:<documentId>`.
 *
 * WHY they are deleted on logout and on losing access: they hold the document's full text. On a
 * shared computer, the next person must not be able to read them from the browser's storage.
 */
export const localCopyName = (userId: string, documentId: string) =>
  `atelier:${userId}:${documentId}`;

const remove = (name: string) =>
  new Promise<void>((done) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => done();
  });

/** Deletes every local copy this person has in this browser. */
export async function deleteLocalCopies(userId: string): Promise<void> {
  if (typeof indexedDB === 'undefined' || !indexedDB.databases) return;
  const all = await indexedDB.databases().catch(() => []);
  await Promise.all(
    all
      .map((db) => db.name ?? '')
      .filter((name) => name.startsWith(`atelier:${userId}:`))
      .map(remove),
  );
}
