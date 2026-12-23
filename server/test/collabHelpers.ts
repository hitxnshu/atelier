import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';
import { createCollab, flushCollab } from '../src/collab/collab';
import { registerCollab } from '../src/collab/registry';
import { attachCollab } from '../src/collab/socket';

/**
 * A real collab server on a random port, registered so REST routes can reach it. With
 * `redisSync`, several can run side by side as separate "instances" synced through Redis.
 */
export async function startCollab(
  debounce = 100,
  options: { redisSync?: boolean; identifier?: string; register?: boolean } = {},
) {
  const collab = createCollab({
    debounce,
    maxDebounce: debounce * 5,
    redisSync: options.redisSync ?? false,
    identifier: options.identifier,
  });
  const http = createServer();
  const wss = attachCollab(http, collab);
  const register = options.register ?? true;
  if (register) registerCollab(collab);
  await new Promise<void>((done) => http.listen(0, done));
  const url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/collab`;
  const providers: HocuspocusProvider[] = [];

  /** A Node client editing `name`, the way the browser does. */
  function connect(token: string, name: string) {
    const document = new Y.Doc();
    const state = { synced: false };
    const websocketProvider = new HocuspocusProviderWebsocket({
      url,
      WebSocketPolyfill: WebSocket,
    });
    const provider = new HocuspocusProvider({
      websocketProvider,
      name,
      document,
      token,
      onSynced: () => {
        state.synced = true;
      },
    });
    provider.attach();
    providers.push(provider);
    return { provider, document, fragment: document.getXmlFragment('default'), state };
  }

  async function stop() {
    for (const p of providers) {
      p.destroy();
      p.configuration.websocketProvider.destroy();
    }
    if (register) registerCollab(null);
    await flushCollab(collab);
    for (const c of wss.clients) c.terminate();
    wss.close();
    await new Promise((done) => http.close(done));
  }
  return { collab, url, connect, stop };
}

export async function until(check: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** Appends a paragraph with this text, the shape TipTap uses. */
export function addParagraph(fragment: Y.XmlFragment, text: string) {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  fragment.insert(fragment.length, [p]);
}

/** The paragraphs' text, joined by newlines. */
export const textOf = (fragment: Y.XmlFragment) =>
  fragment
    .toArray()
    .map((n) => (n instanceof Y.XmlElement ? n.toArray().map(String).join('') : ''))
    .join('\n');
