import type { IncomingMessage, Server } from 'node:http';
import type { Hocuspocus } from '@hocuspocus/server';
import { WebSocketServer, type RawData } from 'ws';
import { env } from '../config/env';
import type { CollabContext } from './collab';

export const COLLAB_PATH = '/collab';
const PING_EVERY = 15_000;

/** Hocuspocus expects a web-standard Request; Node gives us an IncomingMessage. */
function toRequest(req: IncomingMessage): Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(key, value);
    else if (value) for (const v of value) headers.append(key, v);
  }
  return new Request(`http://localhost${req.url ?? '/'}`, { headers });
}

const toBytes = (data: RawData): Uint8Array => {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
};

/** Accepts WebSocket upgrades on /collab and hands them to Hocuspocus. */
export function attachCollab(server: Server, collab: Hocuspocus<CollabContext>): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    // Browsers always send Origin, so this blocks other websites from connecting with a
    // visitor's browser. Non-browser clients send none; they still need a valid token.
    const origin = req.headers.origin;
    if (path !== COLLAB_PATH || (origin && origin !== env.CLIENT_ORIGIN)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const connection = collab.handleConnection(ws, toRequest(req));
      // Pings keep proxies from closing quiet sockets; each pong counts as activity, so
      // Hocuspocus's idle timeout only drops clients that are really gone.
      const ping = setInterval(() => ws.ping(), PING_EVERY);
      ws.on('pong', () => connection.touch());
      ws.on('message', (data) => connection.handleMessage(toBytes(data)));
      ws.on('error', () => ws.terminate());
      ws.on('close', (code, reason) => {
        clearInterval(ping);
        connection.handleClose({ code, reason: reason.toString() });
      });
    });
  });
  return wss;
}
