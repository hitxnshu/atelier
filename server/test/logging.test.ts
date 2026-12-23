import express from 'express';
import request from 'supertest';
import { createLogger, httpLogger } from '../src/lib/logger';
import { start, stop } from './helpers';

/** A logger that writes into memory, with the same settings as the real one. */
function capture() {
  const lines: string[] = [];
  const log = createLogger({ write: (line: string) => void lines.push(line) });
  const app = express();
  app.use(httpLogger(log));
  app.use(express.json());
  app.post(['/login', '/api/share/:token/accept'], (req, res) => {
    req.log.info({ user: { password: 'nested-password', token: 'nested-token' } }, 'handled');
    res.json({ ok: true });
  });
  return { app, log, text: () => lines.join('') };
}

test('secrets never reach the logs: headers, cookies, bodies, tokens, share links', async () => {
  const { app, log, text } = capture();
  // Code that logs raw headers by mistake still gets them redacted.
  log.info({
    req: { headers: { authorization: 'Bearer direct-secret', cookie: 'c=direct-cookie' } },
  });
  await request(app)
    .post('/login')
    .set('Authorization', 'Bearer header-secret')
    .set('Cookie', 'refresh=cookie-secret')
    .send({ email: 'a@example.com', password: 'body-secret' })
    .expect(200);
  await request(app).post('/api/share/raw-share-token-123/accept').expect(200);
  const out = text();
  for (const secret of [
    'header-secret',
    'cookie-secret',
    'body-secret',
    'nested-password',
    'nested-token',
    'raw-share-token-123',
    'direct-secret',
    'direct-cookie',
  ])
    expect(out).not.toContain(secret);
  expect(out).toContain('/api/share/[token]/accept');
  // Every line is JSON and says which instance wrote it.
  for (const line of out.trim().split('\n')) expect(JSON.parse(line).instance).toBeTruthy();
});

test('request ids: kept from upstream when sane, otherwise new, and returned to the client', async () => {
  const { app, text } = capture();
  const kept = await request(app).post('/login').set('X-Request-Id', 'nginx-req-12345').expect(200);
  expect(kept.headers['x-request-id']).toBe('nginx-req-12345');
  expect(text()).toContain('"id":"nginx-req-12345"');
  const replaced = await request(app).post('/login').set('X-Request-Id', '<script>').expect(200);
  expect(replaced.headers['x-request-id']).toMatch(/^[\da-f-]{36}$/);
});

test('4xx requests log as warnings and 5xx as errors', async () => {
  const lines: string[] = [];
  const log = createLogger({ write: (line: string) => void lines.push(line) });
  const app = express();
  app.use(httpLogger(log));
  app.get('/missing', (_req, res) => res.status(404).end());
  app.get('/broken', (_req, res) => res.status(500).end());
  await request(app).get('/missing');
  await request(app).get('/broken');
  const levels = lines.map((l) => (JSON.parse(l) as { level: number }).level);
  expect(levels).toEqual([40, 50]); // pino: 40 warn, 50 error
});

describe('the real app', () => {
  afterAll(stop);
  test('returns a request id on every response', async () => {
    const app = await start();
    const res = await request(app).get('/api/health').expect(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body.ai).toBe(false); // no API key in tests
  });
});
