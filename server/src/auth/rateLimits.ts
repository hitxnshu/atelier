import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { redis } from '../lib/redis';

// Stored in Redis so the limit is shared when several server instances run.
const limiter = (
  prefix: string,
  limit: number,
  keyGenerator: (req: Request) => string,
  windowMs = 15 * 60 * 1000,
  message = 'Too many attempts. Try again in a few minutes.',
) =>
  rateLimit({
    windowMs,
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
        error: { code: 'rate_limited', message },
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

/** AI requests per person per minute. Each one costs real money, so the cap is tight. */
export const AI_PER_MINUTE = 10;
export const createAiLimiter = () =>
  limiter(
    'ai',
    AI_PER_MINUTE,
    (req) => req.userId ?? ip(req),
    60 * 1000,
    'Too many AI requests. Wait a minute and try again.',
  );

/**
 * AI requests per IP per minute. WHY as well as per person: new accounts are free, so the
 * per-person limit alone could be multiplied from one machine.
 */
export const AI_PER_IP_MINUTE = 60;
export const createAiIpLimiter = () =>
  limiter(
    'ai-ip',
    AI_PER_IP_MINUTE,
    ip,
    60 * 1000,
    'Too many AI requests from this network. Wait a minute and try again.',
  );

/** Saving and restoring versions, per person. Each one stores a full copy of the document. */
export const VERSIONS_PER_WINDOW = 30;
export const createVersionLimiter = () =>
  limiter(
    'versions',
    VERSIONS_PER_WINDOW,
    (req) => req.userId ?? ip(req),
    15 * 60 * 1000,
    'Too many versions saved. Try again in a few minutes.',
  );

/** New comments and replies, per person per minute. Each can notify up to 20 people. */
export const COMMENTS_PER_MINUTE = 30;
export const createCommentLimiter = () =>
  limiter(
    'comments',
    COMMENTS_PER_MINUTE,
    (req) => req.userId ?? ip(req),
    60 * 1000,
    'Too many comments. Wait a minute and try again.',
  );
