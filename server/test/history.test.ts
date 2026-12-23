import type { Express } from 'express';
import request from 'supertest';
import * as Y from 'yjs';
import { VERSIONS_PER_WINDOW } from '../src/auth/rateLimits';
import { AUTO_EVERY_CHANGES, KEEP_SAVED, takeSnapshot } from '../src/history/snapshots';
import { redis } from '../src/lib/redis';
import { Comment } from '../src/models/Comment';
import { Notification } from '../src/models/Notification';
import { Snapshot } from '../src/models/Snapshot';
import { addParagraph, startCollab, textOf, until } from './collabHelpers';
import { signup, start, stop } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;
let app: Express;
let owner: User, editor: User, commenter: User, viewer: User, guest: User;
let wsId: string;

type Method = 'get' | 'post';
const as = (u: User, method: Method, path: string) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${u.token}`);

async function newDoc(title = 'History') {
  const res = await as(owner, 'post', `/workspaces/${wsId}/documents`).send({ title });
  return res.body.document.id as string;
}

beforeAll(async () => {
  app = await start();
  [owner, editor, commenter, viewer, guest] = [
    await signup(app),
    await signup(app),
    await signup(app),
    await signup(app),
    await signup(app),
  ];
  wsId = (await as(owner, 'post', '/workspaces').send({ name: 'W' })).body.workspace.id;
  for (const [u, role] of [
    [editor, 'editor'],
    [commenter, 'commenter'],
    [viewer, 'viewer'],
  ] as const)
    await as(owner, 'post', `/workspaces/${wsId}/members`).send({ email: u.email, role });
}, 30_000);
afterAll(stop);
// Tests here save many versions in a row; the limit gets its own test below.
beforeEach(async () => {
  for await (const keys of redis.scanIterator({ MATCH: 'rl:versions:*' }))
    if (keys.length) await redis.del(keys);
});

test('everyone who can read sees history; only editors save or restore', async () => {
  const s = await startCollab();
  try {
    const id = await newDoc();
    const v = (await as(owner, 'post', `/documents/${id}/versions`).send({}).expect(201)).body
      .version.id as string;
    for (const u of [commenter, viewer]) {
      await as(u, 'get', `/documents/${id}/versions`).expect(200);
      await as(u, 'get', `/documents/${id}/versions/${v}`).expect(200);
      await as(u, 'post', `/documents/${id}/versions`).send({}).expect(403);
      await as(u, 'post', `/documents/${id}/versions/${v}/restore`).expect(403);
    }
    await as(editor, 'post', `/documents/${id}/versions`).send({ label: 'Draft' }).expect(201);
    await as(editor, 'post', `/documents/${id}/versions/${v}/restore`).expect(204);
    // A guest who joined with an editor link may save and restore too, on that document only.
    const { token } = (
      await as(owner, 'post', `/documents/${id}/share-links`).send({ role: 'editor' }).expect(201)
    ).body;
    await as(guest, 'post', `/share/${token}/accept`).expect(200);
    await as(guest, 'post', `/documents/${id}/versions`).send({}).expect(201);
    // Not members, not guests: nothing.
    const outsider = await signup(app);
    await as(outsider, 'get', `/documents/${id}/versions`).expect(403);
  } finally {
    await s.stop();
  }
}, 30_000);

test('a version id from another document is not found, and labels are validated', async () => {
  const s = await startCollab();
  try {
    const a = await newDoc('A');
    const b = await newDoc('B');
    const va = (await as(owner, 'post', `/documents/${a}/versions`).send({}).expect(201)).body
      .version.id as string;
    await as(owner, 'get', `/documents/${b}/versions/${va}`).expect(404);
    await as(owner, 'post', `/documents/${b}/versions/${va}/restore`).expect(404);
    await as(owner, 'get', `/documents/${b}/versions/not-an-id`).expect(400);
    await as(owner, 'post', `/documents/${a}/versions`)
      .send({ label: 'x'.repeat(81) })
      .expect(400);
  } finally {
    await s.stop();
  }
}, 30_000);

test('restore is a new change: every open editor shows the old text at once', async () => {
  const s = await startCollab();
  try {
    const id = await newDoc();
    const a = s.connect(owner.token, id);
    const b = s.connect(editor.token, id);
    await until(() => a.state.synced && b.state.synced);
    addParagraph(a.fragment, 'The first draft.');
    await until(() => textOf(b.fragment) === 'The first draft.');
    const v = (
      await as(owner, 'post', `/documents/${id}/versions`).send({ label: 'v1' }).expect(201)
    ).body.version.id as string;

    b.fragment.delete(0, b.fragment.length);
    addParagraph(b.fragment, 'A rewrite nobody liked.');
    await until(() => textOf(a.fragment) === 'A rewrite nobody liked.');

    await as(editor, 'post', `/documents/${id}/versions/${v}/restore`).expect(204);
    await until(() => textOf(a.fragment) === 'The first draft.');
    await until(() => textOf(b.fragment) === 'The first draft.');

    // The content just before the restore was kept, so the restore can be undone.
    const versions = (await as(owner, 'get', `/documents/${id}/versions`).expect(200)).body
      .versions as { kind: string; stats: { chars: number } }[];
    expect(versions[0]).toMatchObject({ kind: 'restore' });
    expect(versions[0]?.stats.chars).toBe('A rewrite nobody liked.'.length);
  } finally {
    await s.stop();
  }
}, 30_000);

test('automatic versions record who changed what, with real character counts', async () => {
  const s = await startCollab(50);
  try {
    const id = await newDoc();
    const c = s.connect(editor.token, id);
    await until(() => c.state.synced);
    addParagraph(c.fragment, '');
    const text = (c.fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;
    for (let i = 0; i < AUTO_EVERY_CHANGES; i++) text.insert(i, 'a');
    let auto = null;
    const end = Date.now() + 8000;
    while (!auto && Date.now() < end) {
      auto = await Snapshot.findOne({ documentId: id, kind: 'auto' });
      if (!auto) await new Promise((r) => setTimeout(r, 100));
    }
    expect(auto).not.toBeNull();
    expect(auto?.authors.map(String)).toEqual([editor.id]);
    expect(auto?.stats?.added).toBeGreaterThan(0);
    expect(auto?.stats?.removed).toBe(0);
  } finally {
    await s.stop();
  }
}, 30_000);

test(`only the newest ${KEEP_SAVED} saved versions are kept`, async () => {
  const id = await newDoc();
  const doc = new Y.Doc();
  addParagraph(doc.getXmlFragment('default'), 'Same text');
  for (let i = 0; i < KEEP_SAVED + 5; i++)
    await takeSnapshot(id, doc, i % 2 ? 'restore' : 'manual', { label: `v${i}` });
  const kept = await Snapshot.find({ documentId: id }).sort({ createdAt: 1, _id: 1 });
  expect(kept).toHaveLength(KEEP_SAVED);
  expect(kept[0]?.label).toBe('v5'); // the oldest five went
});

test(`at most ${VERSIONS_PER_WINDOW} versions saved or restored per person in 15 minutes`, async () => {
  const s = await startCollab();
  try {
    const id = await newDoc();
    const v = (await as(editor, 'post', `/documents/${id}/versions`).send({}).expect(201)).body
      .version.id as string;
    for (let i = 1; i < VERSIONS_PER_WINDOW; i++)
      await as(editor, 'post', `/documents/${id}/versions/${v}/restore`).expect(204);
    const res = await as(editor, 'post', `/documents/${id}/versions`).send({}).expect(429);
    expect(res.body.error.code).toBe('rate_limited');
    await as(owner, 'post', `/documents/${id}/versions`).send({}).expect(201);
  } finally {
    await s.stop();
  }
}, 30_000);

test('deleting a document deletes its versions, comments and notifications', async () => {
  const s = await startCollab();
  try {
    const id = await newDoc();
    await as(owner, 'post', `/documents/${id}/versions`).send({}).expect(201);
    const anchor = { anchor: { type: null, tname: 'default', item: null, assoc: 0 }, head: null };
    await as(editor, 'post', `/documents/${id}/comments`)
      .send({ text: 'Hi', anchor, mentions: [owner.id] })
      .expect(201);
    expect(await Notification.countDocuments({ documentId: id })).toBe(1);
    await request(app)
      .delete(`/api/documents/${id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(204);
    expect(await Snapshot.countDocuments({ documentId: id })).toBe(0);
    expect(await Comment.countDocuments({ documentId: id })).toBe(0);
    expect(await Notification.countDocuments({ documentId: id })).toBe(0);
  } finally {
    await s.stop();
  }
});
