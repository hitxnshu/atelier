import { loginSchema, signupSchema, type AuthResponse, type UserDTO } from '@atelier/shared';
import bcrypt from 'bcrypt';
import { Router, type CookieOptions, type Response } from 'express';
import { env } from '../config/env';
import { HttpError, conflict, unauthorized } from '../lib/httpError';
import { User, type UserDoc } from '../models/User';
import { createAuthLimiters } from './rateLimits';
import { requireAuth, userIdOf } from './requireAuth';
import { REFRESH_TTL, consumeRefresh, dropRefresh, issueRefresh, signAccess } from './tokens';

const COST = 12;
const COOKIE = 'atelier_rt';
const cookieOptions: CookieOptions = {
  httpOnly: true, // page JavaScript (and so an XSS bug) cannot read it
  sameSite: 'lax', // other sites' POST requests do not carry it, which blocks CSRF
  secure: env.COOKIE_SECURE,
  path: '/api/auth',
};
// Compared against when the email is unknown, so both cases take the same time.
const dummyHash = bcrypt.hash('not-a-real-password', COST);

const toDTO = (u: UserDoc): UserDTO => ({
  id: u.id as string,
  name: u.name,
  email: u.email,
  createdAt: u.createdAt.toISOString(),
});

async function startSession(res: Response, user: UserDoc, status = 200) {
  const refresh = await issueRefresh(user.id as string);
  res.cookie(COOKIE, refresh, { ...cookieOptions, maxAge: REFRESH_TTL * 1000 });
  const body: AuthResponse = { user: toDTO(user), accessToken: signAccess(user.id as string) };
  res.status(status).json(body);
}

const readCookie = (cookies: unknown): string | undefined => {
  const value = (cookies as Record<string, unknown> | undefined)?.[COOKIE];
  return typeof value === 'string' ? value : undefined;
};

export function authRoutes(): Router {
  const router = Router();
  const limits = createAuthLimiters();

  router.post('/signup', limits.credentialsPerIp, limits.credentials, async (req, res) => {
    const input = signupSchema.parse(req.body);
    // bcrypt ignores everything past 72 BYTES; the schema counts characters.
    if (Buffer.byteLength(input.password) > 72)
      throw new HttpError(400, 'validation', 'Please check the highlighted fields', {
        password: 'Use a shorter password',
      });
    const passwordHash = await bcrypt.hash(input.password, COST);
    try {
      const user = await User.create({ name: input.name, email: input.email, passwordHash });
      await startSession(res, user, 201);
    } catch (err) {
      // 11000 = unique index violation. Letting the database decide avoids a race.
      if ((err as { code?: unknown }).code === 11000)
        throw conflict('An account with this email already exists');
      throw err;
    }
  });

  router.post('/login', limits.credentialsPerIp, limits.credentials, async (req, res) => {
    const input = loginSchema.parse(req.body);
    const user = await User.findOne({ email: input.email }).select('+passwordHash');
    const ok = await bcrypt.compare(input.password, user?.passwordHash ?? (await dummyHash));
    if (!user || !ok) throw unauthorized('Email or password is incorrect');
    await startSession(res, user);
  });

  router.post('/refresh', limits.refresh, async (req, res) => {
    const token = readCookie(req.cookies);
    if (!token) throw unauthorized();
    const user = await User.findById(await consumeRefresh(token));
    if (!user) throw unauthorized();
    await startSession(res, user);
  });

  router.post('/logout', async (req, res) => {
    const token = readCookie(req.cookies);
    if (token) await dropRefresh(token);
    res.clearCookie(COOKIE, cookieOptions).status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    const user = await User.findById(userIdOf(req));
    if (!user) throw unauthorized();
    res.json({ user: toDTO(user) });
  });
  return router;
}
