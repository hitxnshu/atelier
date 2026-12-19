import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { redis } from '../lib/redis';

// Stored in Redis so the limit is shared when several server instances run (Day 5).
const limiter = (prefix: string, limit: number, keyGenerator: (req: Request) => string) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    keyGenerator,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store: new RedisStore({
      prefix: `rl:${prefix}:`,
      sendCommand: (...args: string[]) => redis.sendCommand(args),
    }),
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: 'rate_limited', message: 'Too many attempts. Try again in a few minutes.' },
      });
    },
  });

// ipKeyGenerator groups IPv6 addresses by subnet; one person can own billions of them.
const ip = (req: Request) => ipKeyGenerator(req.ip ?? '');

// Hashed so emails are not stored in Redis and a huge "email" cannot make a huge key.
function ipAndEmail(req: Request): string {
  const raw = (req.body as { email?: unknown } | undefined)?.email;
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return createHash('sha256')
    .update(`${ip(req)}|${email}`)
    .digest('hex');
}

/** A function, because RedisStore talks to Redis as soon as it is created. */
export const createAuthLimiters = () => ({
  credentials: limiter('cred', 10, ipAndEmail),
  // WHY a second, IP-only limit: the one above is per email, so one IP could still try 10
  // passwords against every account.
  credentialsPerIp: limiter('cred-ip', 100, ip),
  refresh: limiter('refresh', 60, ip),
});

/**
 * Adding a member answers "no account uses that email", and anyone can own a workspace. Capping
 * adds per user stops that being used to test thousands of emails.
 */
export const createMemberAddLimiter = () =>
  limiter('member-add', 30, (req) => req.userId ?? ip(req));
