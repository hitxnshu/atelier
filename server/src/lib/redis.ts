import { createClient } from 'redis';
import { env } from '../config/env';
import { logger } from './logger';

/** Retrying cannot fix a wrong password, so the client gives up and startup fails clearly. */
const isAuthError = (err: Error) => /WRONGPASS|NOAUTH|NOPERM|\bAUTH\b/i.test(err.message);

export const redis = createClient({
  url: env.REDIS_URL,
  socket: {
    // Network blips: retry with growing delays, up to 5s. Bad credentials: stop.
    reconnectStrategy: (retries, cause) =>
      isAuthError(cause) ? cause : Math.min(250 * 2 ** retries, 5000),
  },
});
// Without a listener, a dropped connection would crash the process.
redis.on('error', (err: Error) => logger.error({ err }, 'redis error'));
