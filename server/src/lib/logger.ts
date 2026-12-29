/**
 * Structured JSON logs (pino). One line per event, with the instance that wrote it, so logs from
 * several server instances can be merged and filtered.
 *
 * Never logged: passwords, tokens, cookies, API keys, request bodies (they hold document text
 * and passwords), and raw share-link tokens in URLs (see redact.ts).
 */
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import pino, { type DestinationStream, type Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { env } from '../config/env';
import { INSTANCE_ID } from './instance';
import { redactShareTokens } from './redact';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'req.body',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.apiKey',
  '*.ANTHROPIC_API_KEY',
  '*.GEMINI_API_KEY',
];

export function createLogger(destination?: DestinationStream): Logger {
  return pino(
    {
      level: env.NODE_ENV === 'test' && !destination ? 'silent' : env.LOG_LEVEL,
      base: { pid: process.pid, instance: INSTANCE_ID },
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      serializers: { err: pino.stdSerializers.err },
      ...(env.NODE_ENV === 'development' && !destination
        ? { transport: { target: 'pino-pretty' } }
        : {}),
    },
    destination,
  );
}

export const logger = createLogger();

/** A request id from upstream (nginx, Render) is kept if it looks sane; otherwise a new one. */
const REQUEST_ID = /^[\w.-]{8,64}$/;

/** Logs each request once it finishes: method, path, status, time, request id. */
export function httpLogger(log: Logger = logger) {
  return pinoHttp({
    logger: log,
    genReqId: (req: IncomingMessage, res: ServerResponse) => {
      const incoming = req.headers['x-request-id'];
      const id =
        typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    // Health checks arrive every few seconds and would drown everything else.
    autoLogging: { ignore: (req) => req.url === '/api/health' },
    customLogLevel: (_req, res, err) =>
      err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    serializers: {
      // WHY: a share token in the URL is a working link to the document. Only its hash is
      // stored, so the logs must not keep the raw token either.
      req: (req: { id?: unknown; method?: string; url?: string; remoteAddress?: string }) => ({
        id: req.id,
        method: req.method,
        url: redactShareTokens(req.url),
        remoteAddress: req.remoteAddress,
      }),
      res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
    },
  });
}
