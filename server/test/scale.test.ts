import { COMMENTS_CHANGED_SIGNAL } from '@atelier/shared';
import type { Express } from 'express';
import request from 'supertest';
import * as Y from 'yjs';
import { handleSignalMessage } from '../src/collab/revoke';
import { registerCollab } from '../src/collab/registry';
import { DocumentModel } from '../src/models/Document';
import { addParagraph, startCollab, textOf, until } from './collabHelpers';
import { signup, start, stop } from './helpers';

type User = Awaited<ReturnType<typeof signup>>;
let app: Express;
let owner: User, editor: User;
let wsId: string;

const as = (u: User, method: 'get' | 'post', path: string) =>
  request(app)[method](`/api${path}`).set('Authorization', `Bearer ${u.token}`);

async function newDoc() {
  const res = await as(owner, 'post', `/workspaces/${wsId}/documents`).send({ title: 'Scale' });
  return res.body.document.id as string;
}

beforeAll(async () => {
  app = await start();
  [owner, editor] = [await signup(app), await signup(app)];
  wsId = (await as(owner, 'post', '/workspaces').send({ name: 'W' })).body.workspace.id;
  await as(owner, 'post', `/workspaces/${wsId}/members`).send({
    email: editor.email,
    role: 'editor',
  });
}, 30_000);
afterAll(stop);

test('two instances synced through Redis: editors on each converge, and the state is saved once', async () => {
  // Two separate collab servers, as two processes would be, sharing only Redis and Mongo.
  const a = await startCollab(100, { redisSync: true, identifier: 'test-a', register: false });
  const b = await startCollab(100, { redisSync: true, identifier: 'test-b', register: false });
  try {
    const id = await newDoc();
    const ada = a.connect(owner.token, id);
    const ben = b.connect(editor.token, id);
    await until(() => ada.state.synced && ben.state.synced, 10_000);
    addParagraph(ada.fragment, 'from instance A');
    addParagraph(ben.fragment, 'from instance B');
    await until(
      () =>
        textOf(ada.fragment) === textOf(ben.fragment) &&
        textOf(ada.fragment).includes('from instance A') &&
        textOf(ada.fragment).includes('from instance B'),
      10_000,
    );
    // The saved state holds both edits, whichever instance won the save lock.
    const savedText = async () => {
      const saved = await DocumentModel.findById(id).select('+ydocState');
      const doc = new Y.Doc();
      if (saved?.ydocState) Y.applyUpdate(doc, new Uint8Array(saved.ydocState));
      return textOf(doc.getXmlFragment('default'));
    };
    const end = Date.now() + 10_000;
    while ((await savedText()) !== textOf(ada.fragment) && Date.now() < end)
      await new Promise((r) => setTimeout(r, 200));
    expect(await savedText()).toBe(textOf(ada.fragment));
  } finally {
    await a.stop();
    await b.stop();
  }
}, 30_000);

test("a signal from another instance reaches this instance's editors; bad messages are ignored", async () => {
  const s = await startCollab();
  try {
    const id = await newDoc();
    const client = s.connect(editor.token, id);
    const got: string[] = [];
    client.provider.on('stateless', ({ payload }: { payload: string }) => got.push(payload));
    await until(() => client.state.synced);
    const msg = (o: object) => JSON.stringify({ from: 'another-instance', documentId: id, ...o });
    expect(handleSignalMessage(msg({ payload: COMMENTS_CHANGED_SIGNAL }))).toBe(1);
    await until(() => got.includes(COMMENTS_CHANGED_SIGNAL));
    // Malformed, oversized or our own messages do nothing.
    expect(handleSignalMessage('not json')).toBe(0);
    expect(handleSignalMessage(msg({ payload: 'x'.repeat(65) }))).toBe(0);
    expect(
      handleSignalMessage(JSON.stringify({ from: 'x', documentId: 'nope', payload: 'p' })),
    ).toBe(0);
  } finally {
    await s.stop();
    registerCollab(null);
  }
}, 20_000);
