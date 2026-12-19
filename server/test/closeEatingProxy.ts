import { createServer, connect, type Socket } from 'node:net';

/**
 * A TCP proxy that behaves like the one in front of Render on Day 3: it forwards everything, but
 * swallows WebSocket close frames from the server. So a server that only sends a close frame
 * never reaches the browser; only dropping the TCP connection does.
 */
export function startCloseEatingProxy(
  targetPort: number,
  // Like Render: keep the client's side open after the server has dropped its end.
  { holdClient = false } = {},
): Promise<{ port: number; stop: () => Promise<void> }> {
  const sockets = new Set<Socket>();
  const server = createServer((client) => {
    const upstream = connect(targetPort, '127.0.0.1');
    sockets.add(client).add(upstream);
    client.pipe(upstream);
    let handshakeDone = false;
    let pending = Buffer.alloc(0);
    upstream.on('data', (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      if (!handshakeDone) {
        const end = pending.indexOf('\r\n\r\n');
        if (end === -1) return;
        client.write(pending.subarray(0, end + 4));
        pending = pending.subarray(end + 4);
        handshakeDone = true;
      }
      // Server frames are never masked: opcode in byte 0, length in byte 1 (+2 or +8 bytes).
      while (pending.length >= 2) {
        const opcode = pending[0]! & 0x0f;
        let length = pending[1]! & 0x7f;
        let header = 2;
        if (length === 126) {
          if (pending.length < 4) return;
          length = pending.readUInt16BE(2);
          header = 4;
        } else if (length === 127) {
          if (pending.length < 10) return;
          length = Number(pending.readBigUInt64BE(2));
          header = 10;
        }
        if (pending.length < header + length) return;
        const frame = pending.subarray(0, header + length);
        pending = pending.subarray(header + length);
        if (opcode !== 0x8) client.write(frame); // 0x8 = close: eaten
      }
    });
    const drop = () => {
      client.destroy();
      upstream.destroy();
    };
    upstream.on('close', () => {
      if (!holdClient) drop();
    });
    client.on('close', drop);
    upstream.on('error', drop);
    client.on('error', drop);
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        port: typeof address === 'object' && address ? address.port : 0,
        // close() alone would wait for open connections, and the provider keeps reconnecting.
        stop: () =>
          new Promise<void>((done) => {
            server.close(() => done());
            sockets.forEach((socket) => socket.destroy());
          }),
      });
    }),
  );
}
