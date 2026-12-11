import { ROLES, type Role } from '@atelier/shared';
import type { Express } from 'express';
import request from 'supertest';
import { signup, start, stop } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;
let app: Express;
let outsider: User;
let wsId: string;
let docId: string;
const users = {} as Record<Role, User>;

type Method = 'get' | 'post' | 'patch' | 'delete';
const as = (u: User, method: Method, path: string) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${u.token}`);

beforeAll(async () => {
  app = await start();
  for (const r of ROLES) users[r] = await signup(app);
  outsider = await signup(app);
  const ws = await as(users.owner, 'post', '/workspaces').send({ name: 'Studio' }).expect(201);
  wsId = ws.body.workspace.id;
  for (const r of ROLES.filter((x) => x !== 'owner'))
    await as(users.owner, 'post', `/workspaces/${wsId}/members`)
      .send({ email: users[r].email, role: r })
      .expect(201);
  const doc = await as(users.editor, 'post', `/workspaces/${wsId}/documents`)
    .send({ title: 'Draft' })
    .expect(201);
  docId = doc.body.document.id;
}, 30_000);
afterAll(stop);

test('a non-member gets 403 on every workspace and document route', async () => {
  const routes: [Method, string][] = [
    ['get', `/workspaces/${wsId}`],
    ['patch', `/workspaces/${wsId}`],
    ['delete', `/workspaces/${wsId}`],
    ['get', `/workspaces/${wsId}/members`],
    ['post', `/workspaces/${wsId}/members`],
    ['patch', `/workspaces/${wsId}/members/${outsider.id}`],
    ['delete', `/workspaces/${wsId}/members/${users.viewer.id}`],
    ['get', `/workspaces/${wsId}/documents`],
    ['post', `/workspaces/${wsId}/documents`],
    ['get', `/documents/${docId}`],
    ['patch', `/documents/${docId}`],
    ['delete', `/documents/${docId}`],
  ];
  for (const [m, p] of routes)
    expect([m, p, (await as(outsider, m, p).send({})).status]).toEqual([m, p, 403]);
  expect((await as(outsider, 'get', '/workspaces').expect(200)).body.workspaces).toEqual([]);
});

test('signed-out requests get 401', async () => {
  await request(app).get('/api/workspaces').expect(401);
  await request(app).get(`/api/documents/${docId}`).expect(401);
});

test.each(['commenter', 'viewer'] as const)('%s can read but not write', async (r) => {
  await as(users[r], 'get', `/documents/${docId}`).expect(200);
  await as(users[r], 'post', `/workspaces/${wsId}/documents`).send({}).expect(403);
  await as(users[r], 'patch', `/documents/${docId}`).send({ title: 'x' }).expect(403);
  await as(users[r], 'delete', `/documents/${docId}`).expect(403);
});

test('only the owner manages members and the workspace', async () => {
  for (const r of ['editor', 'commenter', 'viewer'] as const) {
    const self = `/workspaces/${wsId}/members/${users[r].id}`;
    await as(users[r], 'patch', self).send({ role: 'owner' }).expect(403);
    await as(users[r], 'post', `/workspaces/${wsId}/members`)
      .send({ email: outsider.email, role: 'owner' })
      .expect(403);
    await as(users[r], 'delete', `/workspaces/${wsId}`).expect(403);
  }
});

test('editor can rename a document', async () => {
  const res = await as(users.editor, 'patch', `/documents/${docId}`).send({ title: 'New' });
  expect(res.body.document.title).toBe('New');
});

test('the last owner cannot be removed or demoted', async () => {
  const self = `/workspaces/${wsId}/members/${users.owner.id}`;
  await as(users.owner, 'delete', self).expect(409);
  await as(users.owner, 'patch', self).send({ role: 'viewer' }).expect(409);
});

test('bad or unknown ids and bodies are handled', async () => {
  const members = `/workspaces/${wsId}/members`;
  await as(users.owner, 'get', '/workspaces/nope').expect(400);
  await as(users.owner, 'get', `/workspaces/${'0'.repeat(24)}`).expect(404);
  await as(users.owner, 'post', '/workspaces').send({ name: '' }).expect(400);
  await as(users.owner, 'post', members).send({ email: outsider.email, role: 'god' }).expect(400);
  await as(users.owner, 'post', members)
    .send({ email: users.viewer.email, role: 'editor' })
    .expect(409);
});

test('a removed member loses access immediately', async () => {
  await as(users.owner, 'delete', `/workspaces/${wsId}/members/${users.viewer.id}`).expect(204);
  await as(users.viewer, 'get', `/documents/${docId}`).expect(403);
});

test('deleting a workspace deletes its documents', async () => {
  await as(users.owner, 'delete', `/workspaces/${wsId}`).expect(204);
  await as(users.owner, 'get', `/documents/${docId}`).expect(404);
});
