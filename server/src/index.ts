import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app';
import { createCollab, flushCollab } from './collab/collab';
import { registerCollab, startRevokeBus } from './collab/revoke';
import { attachCollab } from './collab/socket';
import { env } from './config/env';
import { logger } from './lib/logger';
import { redis } from './lib/redis';
import { migrateIndexes } from './models/migrate';
import './models/later';

async function main() {
  await Promise.all([mongoose.connect(env.MONGO_URI), redis.connect()]);
  await migrateIndexes();
  const server = createServer(createApp());
  const collab = createCollab();
  registerCollab(collab);
  const stopRevokeBus = await startRevokeBus();
  const wss = attachCollab(server, collab);
  server.listen(env.PORT, () => logger.info(`listening on ${env.PORT}`));

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    // Hosts kill the process shortly after SIGTERM, so do not wait forever.
    setTimeout(() => process.exit(1), 10_000).unref();
    // Order matters: stop new connections, save every open document, then close the database.
    server.close();
    await flushCollab(collab);
    for (const socket of wss.clients) socket.terminate();
    wss.close();
    await stopRevokeBus().catch(() => undefined);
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
