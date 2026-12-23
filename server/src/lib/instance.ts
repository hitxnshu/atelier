import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { env } from '../config/env';

/**
 * Names this server process. Logged on every line, and sent with cross-instance messages so a
 * process can skip its own (it already acted on them).
 */
export const INSTANCE_ID = env.INSTANCE_ID ?? `${hostname()}-${randomUUID().slice(0, 8)}`;
