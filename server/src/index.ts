import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { redis } from './lib/redis';
import { User } from './models/User';
import './models/later';
import { attachEcho } from './ws/echo';

async function main() {
  await Promise.all([mongoose.connect(env.MONGO_URI), redis.connect()]);
  await User.init(); // wait for the unique email index before accepting signups
  const server = createServer(createApp());
  const wss = attachEcho(server);
  server.listen(env.PORT, () => logger.info(`listening on ${env.PORT}`));

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    // Hosts kill the process shortly after SIGTERM, so do not wait forever.
    setTimeout(() => process.exit(1), 10_000).unref();
    for (const socket of wss.clients) socket.terminate();
    wss.close();
    await new Promise((done) => server.close(done));
    await Promise.all([mongoose.disconnect(), redis.close()]);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'failed to start');
  // Exit now: an open Redis or Mongo socket would otherwise keep a half-started process alive.
  process.exit(1);
});
