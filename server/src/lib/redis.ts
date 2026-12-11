import { createClient } from 'redis';
import { env } from '../config/env';
import { logger } from './logger';

export const redis = createClient({ url: env.REDIS_URL });
// Without a listener, a dropped connection would crash the process.
redis.on('error', (err) => logger.error({ err }, 'redis error'));
