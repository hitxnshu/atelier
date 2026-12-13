import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import type { Hocuspocus } from '@hocuspocus/server';
import type { Express } from 'express';
import request from 'supertest';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { createCollab, flushCollab, type CollabContext } from '../src/collab/collab';
import { attachCollab } from '../src/collab/socket';
import { DocumentModel } from '../src/models/Document';
import { signup, start, stop } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;
let app: Express;
let owner: User, editor: User, viewer: User, outsider: User;
let docId: string;
const open: HocuspocusProvider[] = [];

/** A collab server on a random port. Short debounce so saves happen quickly in tests. */
async function startCollab(debounce = 100) {
  const collab = createCollab({ debounce, maxDebounce: debounce * 5 });
  const http = createServer();
  const wss = attachCollab(http, collab);
  await new Promise<void>((done) => http.listen(0, done));
  const url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/collab`;
  return { collab, http, wss, url };
}
async function stopCollab(s: {
  collab: Hocuspocus<CollabContext>;
  http: Server;
  wss: WebSocket.Server;
}) {
  await flushCollab(s.collab);
  for (const c of s.wss.clients) c.terminate();
  s.wss.close();
  await new Promise((done) => s.http.close(done));
}

function connect(url: string, token: string, name = docId) {
  const document = new Y.Doc();
  const events = { synced: false, denied: '' };
  // Jest has no browser WebSocket, so the socket uses the ws package. One socket per client.
  const websocketProvider = new HocuspocusProviderWebsocket({ url, WebSocketPolyfill: WebSocket });
  const provider = new HocuspocusProvider({
    websocketProvider,
    name,
    document,
    token,
    onSynced: () => {
      events.synced = true;
    },
    onAuthenticationFailed: ({ reason }) => {
      events.denied = reason || 'denied';
    },
  });
  provider.attach();
  open.push(provider);
  return { provider, document, text: document.getText('t'), events };
}

async function until(check: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 25));
  }
}

async function savedText(): Promise<string> {
  const doc = await DocumentModel.findById(docId).select('+ydocState');
  if (!doc?.ydocState) return '';
  const copy = new Y.Doc();
  Y.applyUpdate(copy, new Uint8Array(doc.ydocState));
  return copy.getText('t').toString();
}

beforeAll(async () => {
  app = await start();
  [owner, editor, viewer, outsider] = [
    await signup(app),
    await signup(app),
    await signup(app),
    await signup(app),
  ];
  const auth = (u: User) => ({ Authorization: `Bearer ${u.token}` });
  const ws = await request(app).post('/api/workspaces').set(auth(owner)).send({ name: 'W' });
  const wsId = ws.body.workspace.id as string;
  for (const [u, role] of [
    [editor, 'editor'],
    [viewer, 'viewer'],
  ] as const)
    await request(app)
      .post(`/api/workspaces/${wsId}/members`)
      .set(auth(owner))
      .send({ email: u.email, role });
  const doc = await request(app)
    .post(`/api/workspaces/${wsId}/documents`)
    .set(auth(owner))
    .send({});
  docId = doc.body.document.id;
}, 30_000);

afterEach(() => {
  for (const p of open.splice(0)) {
    p.destroy();
    p.configuration.websocketProvider.destroy();
  }
});
afterAll(stop);

test('connections without a valid token or membership are refused', async () => {
  const s = await startCollab();
  const cases = [
    connect(s.url, ''),
    connect(s.url, 'not-a-jwt'),
    connect(s.url, owner.cookie.split('=')[1] ?? ''), // a refresh token is not an access token
    connect(s.url, outsider.token),
    connect(s.url, owner.token, '000000000000000000000000'), // no such document
  ];
  await until(() => cases.every((c) => c.events.denied));
  expect(cases.some((c) => c.events.synced)).toBe(false);
  await stopCollab(s);
});

test('two editors typing at once converge to the same text', async () => {
  const s = await startCollab();
  const a = connect(s.url, owner.token);
  const b = connect(s.url, editor.token);
  await until(() => a.events.synced && b.events.synced);
  // Both insert at position 0 in the same tick, before either sees the other's edit.
  a.text.insert(0, 'alpha ');
  b.text.insert(0, 'beta ');
  await until(() => a.text.toString() === b.text.toString() && a.text.length === 11);
  expect(a.text.toString()).toContain('alpha ');
  expect(a.text.toString()).toContain('beta ');
  await until(() => !a.provider.hasUnsyncedChanges && !b.provider.hasUnsyncedChanges);
  await stopCollab(s);
});

test('edits are saved to Mongo and survive a server restart', async () => {
  const first = await startCollab();
  const a = connect(first.url, owner.token);
  await until(() => a.events.synced);
  const before = a.text.toString();
  a.text.insert(a.text.length, ' saved');
  await until(() => !a.provider.hasUnsyncedChanges);
  await stopCollab(first);
  expect(await savedText()).toBe(`${before} saved`);

  const second = await startCollab();
  const b = connect(second.url, editor.token);
  await until(() => b.events.synced);
  expect(b.text.toString()).toBe(`${before} saved`);
  await stopCollab(second);
});

test('shutdown saves edits that are still waiting for the debounce', async () => {
  const s = await startCollab(60_000); // would not save on its own for a minute
  const a = connect(s.url, owner.token);
  await until(() => a.events.synced);
  a.text.insert(a.text.length, ' flushed');
  await until(() => !a.provider.hasUnsyncedChanges);
  expect(await savedText()).not.toContain('flushed');
  await stopCollab(s);
  expect(await savedText()).toContain('flushed');
});

test("a viewer's edits are refused by the server", async () => {
  const s = await startCollab();
  const o = connect(s.url, owner.token);
  const v = connect(s.url, viewer.token);
  await until(() => o.events.synced && v.events.synced);
  const before = o.text.toString();
  v.text.insert(0, 'HACKED ');
  o.text.insert(o.text.length, ' ok');
  await until(() => o.text.toString() === `${before} ok` && v.text.toString().endsWith(' ok'));
  await new Promise((r) => setTimeout(r, 500)); // give a forbidden update time to arrive
  expect(o.text.toString()).not.toContain('HACKED');
  await stopCollab(s);
  expect(await savedText()).not.toContain('HACKED');
});
