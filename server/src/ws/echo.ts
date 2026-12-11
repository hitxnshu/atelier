import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import { env } from '../config/env';

/** Shortcut: proves the host accepts WebSockets. Hocuspocus replaces it on Day 2. */
export function attachEcho(server: Server): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: '/ws/echo',
    maxPayload: 1024, // unauthenticated, so keep messages tiny
    // Browsers always send Origin. Tools like wscat send none, which is fine for an echo.
    verifyClient: ({ origin }: { origin?: string }) => !origin || origin === env.CLIENT_ORIGIN,
  });
  wss.on('connection', (socket) => {
    socket.on('error', () => socket.terminate());
    socket.on('message', (data, isBinary) => socket.send(data, { binary: isBinary }));
  });
  return wss;
}
