/**
 * Version history: when to take a snapshot, and what it records.
 *
 * WHY snapshots are taken on the server, from its own copy of the document: it is the one copy
 * every edit passes through, so a version can't miss anyone's changes, and a client can't forge
 * one. They are taken during the normal debounced save, so no extra timers run per document.
 */
import diff from 'fast-diff';
import { Types } from 'mongoose';
import * as Y from 'yjs';
import { logger } from '../lib/logger';
import { DocumentModel } from '../models/Document';
import { Snapshot, type SnapshotDoc } from '../models/Snapshot';

/** An automatic version after this long since the last one, if anything changed... */
export const AUTO_EVERY_MS = 10 * 60 * 1000;
/** ...or after this many changes, whichever comes first. */
export const AUTO_EVERY_CHANGES = 300;
/** Older automatic versions are deleted beyond this many. Manual and restore points are kept. */
export const KEEP_AUTO = 100;
/**
 * Saved and restore versions kept per document, the oldest dropped first. WHY a cap: each one
 * is a full copy of the document, and anyone with edit rights can make them.
 */
export const KEEP_SAVED = 50;
/** Above this many characters (old + new), stats show the net change instead of a full diff. */
const MAX_DIFF_CHARS = 200_000;

/** The TipTap Collaboration extension keeps the document in this fragment. */
export const FRAGMENT = 'default';

interface Pending {
  authors: Set<string>;
  changes: number;
}
// Changes since the last version, per document. In memory: a restart forgets who changed what
// since the last version (the content itself is safe in MongoDB). Shortcut, noted in day-4.md.
const pending = new Map<string, Pending>();

export function recordChange(documentName: string, userId: string | undefined): void {
  const entry = pending.get(documentName) ?? { authors: new Set(), changes: 0 };
  if (userId) entry.authors.add(userId);
  entry.changes += 1;
  pending.set(documentName, entry);
}

/** Readable text of the document, one block per line. Used for the "+N −M characters" stats. */
export function plainText(doc: Y.Doc): string {
  const lines: string[] = [];
  const walk = (node: Y.XmlElement | Y.XmlFragment | Y.XmlText | Y.XmlHook): string => {
    if (node instanceof Y.XmlText)
      return node
        .toDelta()
        .map((op: { insert?: unknown }) => (typeof op.insert === 'string' ? op.insert : ''))
        .join('');
    if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment)
      return node
        .toArray()
        .map((child) => walk(child))
        .join('');
    return '';
  };
  for (const block of doc.getXmlFragment(FRAGMENT).toArray()) lines.push(walk(block));
  return lines.join('\n');
}

export function textStats(before: string, after: string) {
  if (before.length + after.length > MAX_DIFF_CHARS) {
    const net = after.length - before.length;
    return { chars: after.length, added: Math.max(net, 0), removed: Math.max(-net, 0) };
  }
  let added = 0;
  let removed = 0;
  for (const [op, text] of diff(before, after)) {
    if (op === diff.INSERT) added += text.length;
    else if (op === diff.DELETE) removed += text.length;
  }
  return { chars: after.length, added, removed };
}

const docFromState = (state: Uint8Array): Y.Doc => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  return doc;
};

/** The latest version's state, or null. */
async function previousText(documentId: string): Promise<{ text: string; at: Date } | null> {
  const prev = await Snapshot.findOne({ documentId })
    .sort({ createdAt: -1 })
    .select('+state createdAt');
  if (!prev) return null;
  const doc = docFromState(new Uint8Array(prev.state));
  const text = plainText(doc);
  doc.destroy();
  return { text, at: prev.createdAt };
}

export async function takeSnapshot(
  documentId: string,
  doc: Y.Doc,
  kind: 'auto' | 'manual' | 'restore',
  options: { createdBy?: string | null; label?: string | null } = {},
): Promise<SnapshotDoc> {
  const prev = await previousText(documentId);
  const changes = pending.get(documentId);
  pending.delete(documentId);
  const snapshot = await Snapshot.create({
    documentId,
    state: Buffer.from(Y.encodeStateAsUpdate(doc)),
    kind,
    label: options.label ?? null,
    createdBy: options.createdBy ?? null,
    authors: [...(changes?.authors ?? [])].map((id) => new Types.ObjectId(id)),
    stats: textStats(prev?.text ?? '', plainText(doc)),
  });
  if (kind === 'auto') await prune(documentId, ['auto'], KEEP_AUTO);
  else await prune(documentId, ['manual', 'restore'], KEEP_SAVED);
  return snapshot;
}

async function prune(
  documentId: string,
  kinds: ('auto' | 'manual' | 'restore')[],
  keep: number,
): Promise<void> {
  const old = await Snapshot.find({ documentId, kind: { $in: kinds } })
    .sort({ createdAt: -1, _id: -1 })
    .skip(keep)
    .select('_id');
  if (old.length) await Snapshot.deleteMany({ _id: { $in: old.map((s) => s._id) } });
}

/**
 * Called after every debounced save. Takes an automatic version if enough changed: at least
 * AUTO_EVERY_CHANGES changes, or any change and AUTO_EVERY_MS since the last version (or since
 * the document was created, for its first version).
 */
export async function maybeAutoSnapshot(documentId: string, doc: Y.Doc): Promise<void> {
  const changes = pending.get(documentId);
  if (!changes || changes.changes === 0) return;
  try {
    const last = await Snapshot.findOne({ documentId }).sort({ createdAt: -1 }).select('createdAt');
    const since =
      last?.createdAt ??
      (await DocumentModel.findById(documentId).select('createdAt'))?.createdAt ??
      new Date();
    const due =
      changes.changes >= AUTO_EVERY_CHANGES || Date.now() - since.getTime() >= AUTO_EVERY_MS;
    const lastAuthor = [...changes.authors].at(-1) ?? null;
    if (due) await takeSnapshot(documentId, doc, 'auto', { createdBy: lastAuthor });
  } catch (err) {
    // A failed version must never fail the save itself.
    logger.error({ err, documentId }, 'auto snapshot failed');
  }
}

export { docFromState };
