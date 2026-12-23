import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ACCESS_CHANGED_SIGNAL } from '@atelier/shared';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import type { Hocuspocus } from '@hocuspocus/server';
import type { Express } from 'express';
import request from 'supertest';
import WebSocket from 'ws';
import * as Y from 'yjs';
import {
  MAX_DOCUMENT_BYTES,
  createCollab,
  flushCollab,
  type CollabContext,
} from '../src/collab/collab';
import {
  REVOKE_CHANNEL,
  handleRevokeMessage,
  registerCollab,
  startRevokeBus,
} from '../src/collab/revoke';
import { redis } from '../src/lib/redis';
import { attachCollab } from '../src/collab/socket';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { DocumentModel } from '../src/models/Document';
import { startCloseEatingProxy } from './closeEatingProxy';
import { signup, start, stop } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;
let app: Express;
let owner: User, editor: User, viewer: User, outsider: User;
let wsId: string;
const auth = (u: User) => ({ Authorization: `Bearer ${u.token}` });
let docId: string;
const open: HocuspocusProvider[] = [];

/** A collab server on a random port. Short debounce so saves happen quickly in tests. */
async function startCollab(debounce = 100) {
  const collab = createCollab({ debounce, maxDebounce: debounce * 5 });
  const http = createServer();
  const wss = attachCollab(http, collab);
  registerCollab(collab); // lets REST routes close connections, as in production
  await new Promise<void>((done) => http.listen(0, done));
  const url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/collab`;
  return { collab, http, wss, url };
}
async function stopCollab(s: {
  collab: Hocuspocus<CollabContext>;
  http: Server;
  wss: WebSocket.Server;
}) {
  registerCollab(null);
  await flushCollab(s.collab);
  for (const c of s.wss.clients) c.terminate();
  s.wss.close();
  await new Promise((done) => s.http.close(done));
}

function connect(url: string, token: string, name = docId) {
  const document = new Y.Doc();
  const events = {
    stateless: [] as string[],
    synced: false,
    denied: '',
    scopes: [] as string[],
  };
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
    onAuthenticated: ({ scope }) => {
      events.scopes.push(scope);
    },
    onStateless: ({ payload }) => {
      events.stateless.push(payload);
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
  const ws = await request(app).post('/api/workspaces').set(auth(owner)).send({ name: 'W' });
  wsId = ws.body.workspace.id as string;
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
  // A token problem is told apart from "no access", so the browser keeps its offline copy.
  expect(cases.map((c) => c.events.denied)).toEqual([
    'invalid-token',
    'invalid-token',
    'invalid-token',
    'permission-denied',
    'permission-denied',
  ]);
  await stopCollab(s);
});

test('a document that reaches the size cap stops taking edits, and stays saveable', async () => {
  const s = await startCollab();
  const id = (
    await request(app).post(`/api/workspaces/${wsId}/documents`).set(auth(owner)).send({})
  ).body.document.id as string;
  const a = connect(s.url, owner.token, id);
  const b = connect(s.url, editor.token, id);
  await until(() => a.events.synced && b.events.synced);
  // Three 1.5 MB pastes (each under the 2 MB message limit) pass the 4 MB cap.
  const chunk = 'x'.repeat(1.5 * 1024 * 1024);
  for (let i = 0; i < 3; i++) a.text.insert(a.text.length, chunk);
  const live = () => s.collab.documents.get(id);
  await until(() => (live()?.getText('t').length ?? 0) >= 3 * chunk.length, 15_000);
  expect(3 * chunk.length).toBeGreaterThan(MAX_DOCUMENT_BYTES);
  await until(() => [...(live()?.getConnections() ?? [])].every((c) => c.readOnly));
  // Further edits, from anyone, no longer reach the server.
  b.text.insert(0, 'AFTER THE CAP ');
  await new Promise((r) => setTimeout(r, 500));
  expect(live()?.getText('t').toString().startsWith('AFTER')).toBe(false);
  // A new connection opens read-only too.
  const c = connect(s.url, editor.token, id);
  await until(() => c.events.synced);
  c.text.insert(0, 'LATE ');
  await new Promise((r) => setTimeout(r, 500));
  expect(live()?.getText('t').toString().startsWith('LATE')).toBe(false);
  await stopCollab(s);
  const saved = await DocumentModel.findById(id).select('+ydocState');
  expect(saved?.ydocState?.length ?? 0).toBeGreaterThan(MAX_DOCUMENT_BYTES);
  expect(saved?.ydocState?.length ?? 0).toBeLessThan(16 * 1024 * 1024);
}, 30_000);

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

/** Adds a fresh user to the workspace with a role, for tests that change their access. */
async function newMember(role: string) {
  const u = await signup(app);
  await request(app)
    .post(`/api/workspaces/${wsId}/members`)
    .set(auth(owner))
    .send({ email: u.email, role })
    .expect(201);
  return u;
}

test('a removed member is disconnected at once and cannot reconnect', async () => {
  const s = await startCollab();
  const m = await newMember('editor');
  const c = connect(s.url, m.token);
  await until(() => c.events.synced);
  await request(app).delete(`/api/workspaces/${wsId}/members/${m.id}`).set(auth(owner)).expect(204);
  await until(() => c.events.denied !== '', 8000);
  await stopCollab(s);
});

test('revocation still lands at once when a proxy swallows the close frame', async () => {
  const s = await startCollab();
  const port = Number(new URL(s.url).port);
  const proxy = await startCloseEatingProxy(port);
  try {
    const m = await newMember('editor');
    const c = connect(`ws://127.0.0.1:${proxy.port}/collab`, m.token);
    await until(() => c.events.synced);
    await request(app)
      .delete(`/api/workspaces/${wsId}/members/${m.id}`)
      .set(auth(owner))
      .expect(204);
    // Well under the 15s keep-alive: only dropping the TCP connection gets through this proxy.
    await until(() => c.events.denied !== '', 4000);
  } finally {
    await proxy.stop();
    await stopCollab(s);
  }
}, 15_000);

test('behind a proxy that holds the browser open, the browser is still told at once', async () => {
  const s = await startCollab();
  const proxy = await startCloseEatingProxy(Number(new URL(s.url).port), { holdClient: true });
  try {
    const m = await newMember('editor');
    const c = connect(`ws://127.0.0.1:${proxy.port}/collab`, m.token);
    await until(() => c.events.synced);
    await request(app)
      .delete(`/api/workspaces/${wsId}/members/${m.id}`)
      .set(auth(owner))
      .expect(204);
    await until(() => c.events.stateless.includes(ACCESS_CHANGED_SIGNAL), 2000);
  } finally {
    await proxy.stop();
    await stopCollab(s);
  }
}, 15_000);

test('a revocation published by another server process closes the socket here', async () => {
  const s = await startCollab();
  const stopBus = await startRevokeBus();
  try {
    const m = await newMember('editor');
    const c = connect(s.url, m.token);
    await until(() => c.events.synced);
    // What another process sends when the REST request that changed access landed there.
    const message = { from: 'another-process', documentIds: [docId], userIds: [m.id] };
    await redis.publish(REVOKE_CHANNEL, JSON.stringify(message));
    // Closed, then reconnected and authenticated again (access itself did not change here).
    await until(() => c.events.scopes.length === 2, 8000);
  } finally {
    await stopBus();
    await stopCollab(s);
  }
}, 15_000);

test('malformed revoke messages are ignored', () => {
  expect(handleRevokeMessage('not json')).toBe(0);
  expect(handleRevokeMessage(JSON.stringify({ from: 'x', documentIds: ['$where'] }))).toBe(0);
  expect(handleRevokeMessage(JSON.stringify({ documentIds: [docId] }))).toBe(0);
});

test('a role change applies to an open connection: editor to viewer becomes read-only', async () => {
  const s = await startCollab();
  const m = await newMember('editor');
  const o = connect(s.url, owner.token);
  const c = connect(s.url, m.token);
  await until(() => o.events.synced && c.events.synced);
  expect(c.events.scopes).toEqual(['read-write']);
  await request(app)
    .patch(`/api/workspaces/${wsId}/members/${m.id}`)
    .set(auth(owner))
    .send({ role: 'viewer' })
    .expect(200);
  await until(() => c.events.scopes.at(-1) === 'readonly', 8000);
  await until(() => c.provider.isSynced);
  c.text.insert(0, 'DEMOTED ');
  o.text.insert(o.text.length, ' still-owner');
  await until(() => c.text.toString().includes('still-owner'));
  await new Promise((r) => setTimeout(r, 500));
  expect(o.text.toString()).not.toContain('DEMOTED');
  await stopCollab(s);
});

test('presence always shows the real user, whatever the client claims', async () => {
  const s = await startCollab();
  const a = connect(s.url, owner.token);
  const b = connect(s.url, editor.token);
  await until(() => a.events.synced && b.events.synced);
  a.provider.setAwarenessField('user', { id: editor.id, name: 'Mallory', color: 'red;}*{x' });
  a.provider.setAwarenessField('evil', 'x'.repeat(1000));
  const aId = a.document.clientID;
  await until(() => !!b.provider.awareness?.getStates().get(aId)?.user);
  const seen = b.provider.awareness?.getStates().get(aId);
  expect(seen?.user).toMatchObject({ id: owner.id, name: 'Test' });
  // A real #rrggbb string: the TipTap cursor plugin silently draws nothing for anything else.
  expect(seen?.user.color).toMatch(/^#[0-9a-f]{6}$/);
  expect(seen?.user.slot).toBeGreaterThanOrEqual(1);
  expect(seen?.evil).toBeUndefined();
  await stopCollab(s);
});

test('oversized cursor data is not relayed to other people', async () => {
  const s = await startCollab();
  const a = connect(s.url, viewer.token);
  const b = connect(s.url, owner.token);
  try {
    await until(() => a.events.synced && b.events.synced);
    const aId = a.document.clientID;
    const huge = { type: null, tname: 'x'.repeat(100_000), item: null, assoc: 0 };
    a.provider.setAwarenessField('cursor', { anchor: huge, head: huge });
    await new Promise((r) => setTimeout(r, 500));
    expect(b.provider.awareness?.getStates().get(aId)?.cursor).toBeUndefined();
    // A normal-sized cursor still gets through.
    const small = { type: null, tname: 'default', item: null, assoc: 0 };
    a.provider.setAwarenessField('cursor', { anchor: small, head: small });
    await until(() => !!b.provider.awareness?.getStates().get(aId)?.cursor);
  } finally {
    await stopCollab(s);
  }
});

/** The Hocuspocus wire format, written by hand: what a modified client could send. */
const frame = (doc: string, write: (e: encoding.Encoder) => void) => {
  const e = encoding.createEncoder();
  encoding.writeVarString(e, doc);
  write(e);
  return encoding.toUint8Array(e);
};
const AUTH = 2;
const SYNC = 0;

function rawClient(url: string) {
  const socket = new WebSocket(url);
  const scopes: string[] = [];
  socket.on('message', (data: Buffer) => {
    const d = decoding.createDecoder(new Uint8Array(data));
    decoding.readVarString(d);
    if (decoding.readVarUint(d) !== AUTH) return;
    if (decoding.readVarUint(d) === 2) scopes.push(decoding.readVarString(d)); // Authenticated
  });
  return { socket, scopes, opened: new Promise((r) => socket.once('open', r)) };
}

function textUpdate(text: string) {
  const y = new Y.Doc();
  y.getText('t').insert(0, text);
  return Y.encodeStateAsUpdate(y);
}

test('a hand-made WebSocket client with a viewer token cannot write', async () => {
  const s = await startCollab();
  const o = connect(s.url, owner.token);
  await until(() => o.events.synced);
  const before = o.text.toString();

  // 1. No token at all: updates are queued until auth, then dropped with the socket.
  const anon = rawClient(s.url);
  await anon.opened;
  anon.socket.send(
    frame(docId, (e) => {
      encoding.writeVarUint(e, SYNC);
      encoding.writeVarUint(e, 2); // yjs update
      encoding.writeVarUint8Array(e, textUpdate('ANON '));
    }),
  );

  // 2. A viewer token: authenticated read-only, then both write paths are tried.
  const v = rawClient(s.url);
  await v.opened;
  v.socket.send(
    frame(docId, (e) => {
      encoding.writeVarUint(e, AUTH);
      encoding.writeVarUint(e, 0); // token
      encoding.writeVarString(e, viewer.token);
      encoding.writeVarString(e, '4.10.0');
    }),
  );
  await until(() => v.scopes.length > 0);
  expect(v.scopes).toEqual(['readonly']);
  for (const step of [1, 2])
    // sync step 2 and plain update
    v.socket.send(
      frame(docId, (e) => {
        encoding.writeVarUint(e, SYNC);
        encoding.writeVarUint(e, step);
        encoding.writeVarUint8Array(e, textUpdate(`RAW${step} `));
      }),
    );

  await new Promise((r) => setTimeout(r, 800));
  expect(o.text.toString()).toBe(before);
  anon.socket.close();
  v.socket.close();
  await stopCollab(s);
  expect(await savedText()).toBe(before);
});
