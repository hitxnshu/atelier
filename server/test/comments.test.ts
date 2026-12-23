import type { Express } from 'express';
import request from 'supertest';
import { COMMENTS_PER_MINUTE } from '../src/auth/rateLimits';
import { redis } from '../src/lib/redis';
import { signup, start, stop } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;
let app: Express;
let owner: User, editor: User, commenter: User, viewer: User, outsider: User;
let wsId: string, docId: string;

type Method = 'get' | 'post' | 'patch' | 'delete';
const as = (u: User, method: Method, path: string) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${u.token}`);

const anchor = { anchor: { type: null, tname: 'default', item: null, assoc: 0 }, head: null };
const comment = (u: User, body: object, id = docId) =>
  as(u, 'post', `/documents/${id}/comments`).send(body);
const unread = async (u: User) =>
  (await as(u, 'get', '/notifications').expect(200)).body.unread as number;

beforeAll(async () => {
  app = await start();
  [owner, editor, commenter, viewer, outsider] = [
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
  docId = (await as(owner, 'post', `/workspaces/${wsId}/documents`).send({ title: 'Notes' })).body
    .document.id;
}, 30_000);
afterAll(stop);
// The comment limit is per minute; tests here comment far more than a person would.
beforeEach(async () => {
  for await (const keys of redis.scanIterator({ MATCH: 'rl:comments:*' }))
    if (keys.length) await redis.del(keys);
});

test('commenters and up can comment; viewers and outsiders cannot', async () => {
  await comment(viewer, { text: 'Hi', anchor }).expect(403);
  await comment(outsider, { text: 'Hi', anchor }).expect(403);
  await as(outsider, 'get', `/documents/${docId}/comments`).expect(403);
  for (const u of [commenter, editor, owner]) await comment(u, { text: 'Hi', anchor }).expect(201);
  const list = (await as(viewer, 'get', `/documents/${docId}/comments`).expect(200)).body.comments;
  expect(list.length).toBeGreaterThanOrEqual(3);
});

test('a guest commenter can comment on that one document only', async () => {
  const guest = await signup(app);
  const { token } = (
    await as(owner, 'post', `/documents/${docId}/share-links`)
      .send({ role: 'commenter' })
      .expect(201)
  ).body;
  await as(guest, 'post', `/share/${token}/accept`).expect(200);
  await comment(guest, { text: 'From a guest', anchor }).expect(201);
  const other = (await as(owner, 'post', `/workspaces/${wsId}/documents`).send({})).body.document
    .id;
  await comment(guest, { text: 'Elsewhere', anchor }, other).expect(403);
});

test('input is validated: empty, too long, oversized anchor, too many mentions', async () => {
  await comment(owner, { text: '   ' }).expect(400);
  await comment(owner, { text: 'x'.repeat(2001) }).expect(400);
  const huge = { anchor: { tname: 'x'.repeat(1000) }, head: null };
  await comment(owner, { text: 'Hi', anchor: huge }).expect(400);
  const ids = Array.from({ length: 21 }, () => editor.id);
  await comment(owner, { text: 'Hi', mentions: ids }).expect(400);
});

test('replies stay one level deep and carry no anchor', async () => {
  const top = (await comment(owner, { text: 'Thread', anchor }).expect(201)).body.comment.id;
  const reply = (await comment(editor, { text: 'Reply', parentId: top }).expect(201)).body.comment;
  expect(reply.parentId).toBe(top);
  // Replying to a reply joins the same thread.
  const deeper = (await comment(owner, { text: 'Again', parentId: reply.id }).expect(201)).body
    .comment;
  expect(deeper.parentId).toBe(top);
  await comment(owner, { text: 'x', parentId: top, anchor }).expect(400);
  // A comment from another document can't be a parent.
  const other = (await as(owner, 'post', `/workspaces/${wsId}/documents`).send({})).body.document
    .id;
  const foreign = (await comment(owner, { text: 'There', anchor }, other).expect(201)).body.comment
    .id;
  await comment(owner, { text: 'x', parentId: foreign }).expect(404);
});

test('only the author edits; author or editors resolve; author or owner deletes', async () => {
  const id = (await comment(commenter, { text: 'Mine', anchor }).expect(201)).body.comment.id;
  await as(editor, 'patch', `/comments/${id}`).send({ text: 'Not yours' }).expect(403);
  await as(owner, 'patch', `/comments/${id}`).send({ text: 'Not yours' }).expect(403);
  await as(commenter, 'patch', `/comments/${id}`).send({ text: 'Mine, edited' }).expect(200);
  await as(viewer, 'patch', `/comments/${id}`).send({ resolved: true }).expect(403);
  await as(editor, 'patch', `/comments/${id}`).send({ resolved: true }).expect(200);
  // A resolved thread takes no replies until someone reopens it.
  await comment(commenter, { text: 'Late reply', parentId: id }).expect(409);
  await as(editor, 'patch', `/comments/${id}`).send({ resolved: false }).expect(200);
  await comment(commenter, { text: 'Reply after reopening', parentId: id }).expect(201);
  await as(editor, 'patch', `/comments/${id}`).send({ resolved: true }).expect(200);
  await as(outsider, 'patch', `/comments/${id}`).send({ resolved: false }).expect(404);
  await as(editor, 'delete', `/comments/${id}`).expect(403);
  await as(outsider, 'delete', `/comments/${id}`).expect(404);
  await as(owner, 'delete', `/comments/${id}`).expect(204);
  const own = (await comment(editor, { text: 'Oops', anchor }).expect(201)).body.comment.id;
  await as(editor, 'delete', `/comments/${own}`).expect(204);
});

test('mentions notify readers only, never yourself, and never outsiders', async () => {
  const before = { editor: await unread(editor), outsider: await unread(outsider) };
  const res = await comment(commenter, {
    text: '@Editor @Outsider @Me have a look',
    anchor,
    mentions: [editor.id, outsider.id, commenter.id],
  }).expect(201);
  expect(res.body.comment.mentions.map((m: { id: string }) => m.id)).toEqual([editor.id]);
  expect(await unread(editor)).toBe(before.editor + 1);
  expect(await unread(outsider)).toBe(before.outsider);
  const n = (await as(editor, 'get', '/notifications').expect(200)).body.notifications[0];
  expect(n).toMatchObject({ type: 'mention', documentId: docId, documentTitle: 'Notes' });
  expect(n.actor.id).toBe(commenter.id);
});

test('a reply notifies the thread author; people only see and mark their own', async () => {
  const top = (await comment(owner, { text: 'Question', anchor }).expect(201)).body.comment.id;
  const before = await unread(owner);
  await comment(editor, { text: 'Answer', parentId: top }).expect(201);
  expect(await unread(owner)).toBe(before + 1);
  const mine = (await as(owner, 'get', '/notifications').expect(200)).body.notifications;
  // Someone else's ids do nothing for them.
  await as(editor, 'post', '/notifications/read')
    .send({ ids: mine.map((x: { id: string }) => x.id) })
    .expect(204);
  expect(await unread(owner)).toBe(before + 1);
  await as(owner, 'post', '/notifications/read').send({ all: true }).expect(204);
  expect(await unread(owner)).toBe(0);
  await as(owner, 'post', '/notifications/read').send({ ids: [] }).expect(400);
});

test('notifications for a document you lost access to are hidden', async () => {
  const leaver = await signup(app);
  await as(owner, 'post', `/workspaces/${wsId}/members`).send({
    email: leaver.email,
    role: 'viewer',
  });
  await comment(owner, { text: 'For the leaver', anchor, mentions: [leaver.id] }).expect(201);
  expect(await unread(leaver)).toBe(1);
  await as(owner, 'delete', `/workspaces/${wsId}/members/${leaver.id}`).expect(204);
  const res = (await as(leaver, 'get', '/notifications').expect(200)).body;
  expect(res).toEqual({ notifications: [], unread: 0 });
});

test('the mention picker lists readers by name, without emails', async () => {
  const list = (await as(commenter, 'get', `/documents/${docId}/people`).expect(200)).body.people;
  const ids = list.map((p: { id: string }) => p.id);
  expect(ids).toEqual(expect.arrayContaining([owner.id, editor.id, viewer.id]));
  expect(ids).not.toContain(outsider.id);
  expect(JSON.stringify(list)).not.toContain('@example.com');
  await as(outsider, 'get', `/documents/${docId}/people`).expect(403);
});

test("deleting a thread can't take other people's replies with it, except for the owner", async () => {
  const top = (await comment(commenter, { text: 'Thread', anchor }).expect(201)).body.comment.id;
  await comment(commenter, { text: 'My own follow-up', parentId: top }).expect(201);
  await comment(editor, { text: 'Their reply', parentId: top }).expect(201);
  await as(commenter, 'delete', `/comments/${top}`).expect(409);
  await as(owner, 'delete', `/comments/${top}`).expect(204);
  // With only their own replies, the author may delete the whole thread.
  const mine = (await comment(commenter, { text: 'Alone', anchor }).expect(201)).body.comment.id;
  await comment(commenter, { text: 'Still alone', parentId: mine }).expect(201);
  await as(commenter, 'delete', `/comments/${mine}`).expect(204);
});

test('an author who lost comment rights can no longer delete their comments', async () => {
  const author = await signup(app);
  await as(owner, 'post', `/workspaces/${wsId}/members`).send({
    email: author.email,
    role: 'commenter',
  });
  const id = (await comment(author, { text: 'Before', anchor }).expect(201)).body.comment.id;
  await as(owner, 'patch', `/workspaces/${wsId}/members/${author.id}`).send({ role: 'viewer' });
  await as(author, 'delete', `/comments/${id}`).expect(403);
});

test(`at most ${COMMENTS_PER_MINUTE} comments a minute per person`, async () => {
  for (let i = 0; i < COMMENTS_PER_MINUTE; i++)
    await comment(editor, { text: `Note ${i}`, anchor }).expect(201);
  const res = await comment(editor, { text: 'One too many', anchor }).expect(429);
  expect(res.body.error.code).toBe('rate_limited');
  await comment(commenter, { text: 'Someone else', anchor }).expect(201);
}, 20_000);
