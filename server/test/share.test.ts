import type { Express } from 'express';
import request from 'supertest';
import { redactShareTokens } from '../src/lib/redact';
import { DocumentModel } from '../src/models/Document';
import { migrateIndexes } from '../src/models/migrate';
import { ShareLink } from '../src/models/ShareLink';
import { signup, start, stop } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;
let app: Express;
let owner: User, editor: User, guest: User, other: User;
let wsId: string, docId: string;

type Method = 'get' | 'post' | 'patch' | 'delete';
const as = (u: User, method: Method, path: string) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${u.token}`);

async function makeLink(role = 'viewer', expiresInDays: number | null = null) {
  const res = await as(owner, 'post', `/documents/${docId}/share-links`)
    .send({ role, expiresInDays })
    .expect(201);
  return res.body as { token: string; link: { id: string } };
}

beforeAll(async () => {
  app = await start();
  [owner, editor, guest, other] = [
    await signup(app),
    await signup(app),
    await signup(app),
    await signup(app),
  ];
  wsId = (await as(owner, 'post', '/workspaces').send({ name: 'W' })).body.workspace.id;
  await as(owner, 'post', `/workspaces/${wsId}/members`).send({
    email: editor.email,
    role: 'editor',
  });
  docId = (await as(owner, 'post', `/workspaces/${wsId}/documents`).send({ title: 'Plan' })).body
    .document.id;
}, 30_000);
afterAll(stop);

test('only owners can create, list or revoke links', async () => {
  for (const u of [editor, other]) {
    await as(u, 'post', `/documents/${docId}/share-links`).send({ role: 'viewer' }).expect(403);
    await as(u, 'get', `/documents/${docId}/share-links`).expect(403);
  }
  const { link } = await makeLink();
  await as(editor, 'delete', `/documents/${docId}/share-links/${link.id}`).expect(403);
});

test('links can never grant owner, and bad input is rejected', async () => {
  await as(owner, 'post', `/documents/${docId}/share-links`).send({ role: 'owner' }).expect(400);
  await as(owner, 'post', `/documents/${docId}/share-links`)
    .send({ role: 'viewer', expiresInDays: 365 })
    .expect(400);
});

test('only a hash of the token is stored', async () => {
  const { token, link } = await makeLink();
  const saved = await ShareLink.findById(link.id).lean();
  expect(JSON.stringify(saved)).not.toContain(token);
});

test('joining by link opens that document only, at the link role, capped for guests', async () => {
  const { token } = await makeLink('editor');
  await as(guest, 'get', `/documents/${docId}`).expect(403);
  const preview = await as(guest, 'get', `/share/${token}`).expect(200);
  expect(preview.body).toEqual({ documentTitle: 'Plan', role: 'editor', alreadyHasAccess: false });
  await as(guest, 'post', `/share/${token}/accept`).expect(200);

  const doc = await as(guest, 'get', `/documents/${docId}`).expect(200);
  expect(doc.body).toMatchObject({ role: 'editor', guest: true });
  await as(guest, 'patch', `/documents/${docId}`).send({ title: 'Plan v2' }).expect(200);
  // Guests never get the workspace, deletion or sharing.
  await as(guest, 'get', `/workspaces/${wsId}`).expect(403);
  await as(guest, 'get', `/workspaces/${wsId}/documents`).expect(403);
  await as(guest, 'delete', `/documents/${docId}`).expect(403);
  await as(guest, 'post', `/documents/${docId}/share-links`).send({ role: 'viewer' }).expect(403);

  const shared = await as(guest, 'get', '/documents/shared').expect(200);
  expect(shared.body.documents.map((d: { id: string }) => d.id)).toEqual([docId]);
});

test('a weaker link never lowers access, and members keep their role', async () => {
  const { token } = await makeLink('viewer');
  await as(guest, 'post', `/share/${token}/accept`).expect(200);
  expect((await as(guest, 'get', `/documents/${docId}`)).body.role).toBe('editor');
  await as(editor, 'post', `/share/${token}/accept`).expect(200);
  expect((await as(editor, 'get', `/documents/${docId}`)).body).toMatchObject({
    role: 'editor',
    guest: false,
  });
});

test('revoking a link removes everyone who joined through it', async () => {
  const { token, link } = await makeLink('commenter');
  await as(other, 'post', `/share/${token}/accept`).expect(200);
  await as(other, 'get', `/documents/${docId}`).expect(200);
  const list = await as(owner, 'get', `/documents/${docId}/share-links`).expect(200);
  expect(list.body.links.find((l: { id: string }) => l.id === link.id).joined).toBe(1);

  await as(owner, 'delete', `/documents/${docId}/share-links/${link.id}`).expect(204);
  await as(other, 'get', `/documents/${docId}`).expect(403);
  await as(other, 'get', `/share/${token}`).expect(404);
});

test('expired, malformed and unknown links are refused', async () => {
  const { token, link } = await makeLink('viewer', 1);
  await ShareLink.updateOne({ _id: link.id }, { expiresAt: new Date(Date.now() - 1000) });
  await as(other, 'get', `/share/${token}`).expect(410);
  await as(other, 'post', `/share/${token}/accept`).expect(410);
  await as(other, 'get', '/share/not-a-token').expect(404);
  await as(other, 'get', `/share/${'A'.repeat(43)}`).expect(404);
  await request(app).get(`/api/share/${token}`).expect(401);
});

test('deleting the document removes its links', async () => {
  const { token } = await makeLink();
  await as(owner, 'delete', `/documents/${docId}`).expect(204);
  await as(guest, 'get', `/share/${token}`).expect(404);
  expect(await ShareLink.countDocuments({ documentId: docId })).toBe(0);
});

test('a stale unique token index from the old schema is dropped, so many links can exist', async () => {
  // Recreate the Day 1 placeholder index that broke the second link in a real database.
  await ShareLink.collection.createIndex({ token: 1 }, { unique: true });
  await migrateIndexes();
  const names = (await ShareLink.collection.indexes()).map((i) => i.name);
  expect(names).not.toContain('token_1');
  // The previous test deleted the shared document, so use a fresh one.
  docId = (await as(owner, 'post', `/workspaces/${wsId}/documents`).send({ title: 'Two' })).body
    .document.id;
  await makeLink('viewer');
  await makeLink('editor');
});

/** A fresh document in the shared workspace, so these tests do not depend on earlier ones. */
async function freshDoc(title: string) {
  docId = (await as(owner, 'post', `/workspaces/${wsId}/documents`).send({ title })).body.document
    .id;
  return docId;
}

test('when a link expires, people who already joined through it lose access too', async () => {
  const id = await freshDoc('Expiring');
  const u = await signup(app);
  const { token } = await makeLink('editor', 1);
  await as(u, 'post', `/share/${token}/accept`).expect(200);
  await as(u, 'get', `/documents/${id}`).expect(200);
  // A day later: move both the link and the entry copied from it into the past.
  const past = new Date(Date.now() - 1000);
  await ShareLink.updateMany({ documentId: id }, { expiresAt: past });
  await DocumentModel.updateOne({ _id: id }, { $set: { 'guests.$[].expiresAt': past } });
  await as(u, 'get', `/documents/${id}`).expect(403);
  expect((await as(u, 'get', '/documents/shared').expect(200)).body.documents).toHaveLength(0);
});

test('a join that races a revoke is undone, so no orphaned guest remains', async () => {
  const id = await freshDoc('Race');
  const u = await signup(app);
  const { token } = await makeLink('editor');
  // Pretend the owner revoked the link after accept found it, before it finished.
  const spy = jest.spyOn(ShareLink, 'exists').mockResolvedValueOnce(null);
  try {
    await as(u, 'post', `/share/${token}/accept`).expect(404);
  } finally {
    spy.mockRestore();
  }
  const doc = await DocumentModel.findById(id);
  expect(doc?.guests.some((g) => g.userId.equals(u.id))).toBe(false);
  await as(u, 'get', `/documents/${id}`).expect(403);
});

test('a guest who is then added as a viewer member gets viewer rights only', async () => {
  const id = await freshDoc('Mixed');
  const u = await signup(app);
  const { token } = await makeLink('editor');
  await as(u, 'post', `/share/${token}/accept`).expect(200);
  await as(owner, 'post', `/workspaces/${wsId}/members`)
    .send({ email: u.email, role: 'viewer' })
    .expect(201);
  const res = await as(u, 'get', `/documents/${id}`).expect(200);
  expect(res.body).toMatchObject({ role: 'viewer', guest: false });
  // Neither an editor link nor viewer membership allows deleting the document.
  await as(u, 'delete', `/documents/${id}`).expect(403);
  const doc = await DocumentModel.findById(id);
  expect(doc?.guests.some((g) => g.userId.equals(u.id))).toBe(false);
});

test('share tokens never reach the request logs', () => {
  const token = 'A'.repeat(43);
  expect(redactShareTokens(`/api/share/${token}/accept`)).toBe('/api/share/[token]/accept');
  expect(redactShareTokens(`/api/share/${token}`)).toBe('/api/share/[token]');
  expect(redactShareTokens('/api/documents/abc/share-links/def')).toBe(
    '/api/documents/abc/share-links/def',
  );
});

test('adding members is rate limited, so emails cannot be tested in bulk', async () => {
  const prober = await signup(app);
  const ws = (await as(prober, 'post', '/workspaces').send({ name: 'Probe' })).body.workspace.id;
  for (let i = 0; i < 30; i++)
    await as(prober, 'post', `/workspaces/${ws}/members`)
      .send({ email: `nobody${i}@example.com`, role: 'viewer' })
      .expect(404);
  await as(prober, 'post', `/workspaces/${ws}/members`)
    .send({ email: 'one-more@example.com', role: 'viewer' })
    .expect(429);
});
