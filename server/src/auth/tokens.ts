import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { unauthorized } from '../lib/httpError';
import { redis } from '../lib/redis';

const ACCESS_TTL = 15 * 60;
export const REFRESH_TTL = 7 * 24 * 60 * 60;
// Each user's tokens are listed in a set so all of them can be revoked at once.
const tokenKey = (jti: string) => `rt:${jti}`;
const userKey = (userId: string) => `rtu:${userId}`;

export const signAccess = (userId: string) =>
  jwt.sign({}, env.JWT_ACCESS_SECRET, { subject: userId, expiresIn: ACCESS_TTL });

function verify(token: string, secret: string): { sub: string; jti?: string } {
  try {
    // Pinning the algorithm stops a forged token from choosing its own ("alg: none").
    const p = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (typeof p === 'string' || !p.sub) throw new Error('bad payload');
    return { sub: p.sub, ...(p.jti ? { jti: p.jti } : {}) };
  } catch {
    throw unauthorized('Your session has expired');
  }
}
export const verifyAccess = (token: string): string => verify(token, env.JWT_ACCESS_SECRET).sub;

export async function issueRefresh(userId: string): Promise<string> {
  const jti = randomUUID();
  await redis
    .multi()
    .set(tokenKey(jti), userId, { EX: REFRESH_TTL })
    .sAdd(userKey(userId), jti)
    .expire(userKey(userId), REFRESH_TTL)
    .exec();
  return jwt.sign({}, env.JWT_REFRESH_SECRET, {
    subject: userId,
    jwtid: jti,
    expiresIn: REFRESH_TTL,
  });
}

async function revokeAll(userId: string): Promise<void> {
  const jtis = await redis.sMembers(userKey(userId));
  await redis.del([userKey(userId), ...jtis.map(tokenKey)]);
}

/** Uses up a refresh token. Each one works exactly once. */
export async function consumeRefresh(token: string): Promise<string> {
  const { sub, jti } = verify(token, env.JWT_REFRESH_SECRET);
  if (!jti) throw unauthorized();
  // GETDEL is atomic, so two requests with the same token cannot both succeed.
  const owner = await redis.getDel(tokenKey(jti));
  if (owner !== sub) {
    // A valid signature on an already used token suggests it was stolen. Sign out everywhere.
    await revokeAll(sub);
    throw unauthorized('Your session has expired');
  }
  await redis.sRem(userKey(sub), jti);
  return sub;
}

/** Logout: deletes the token if it is ours, and never fails. */
export async function dropRefresh(token: string): Promise<void> {
  try {
    const { sub, jti } = verify(token, env.JWT_REFRESH_SECRET);
    if (jti) await redis.multi().del(tokenKey(jti)).sRem(userKey(sub), jti).exec();
  } catch {
    // An expired or invalid token is already as good as logged out.
  }
}
