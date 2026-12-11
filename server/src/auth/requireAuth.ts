import type { Request, RequestHandler } from 'express';
import { unauthorized } from '../lib/httpError';
import { verifyAccess } from './tokens';

declare module 'express-serve-static-core' {
  interface Request {
    userId?: string;
  }
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  req.userId = verifyAccess(header.slice(7));
  next();
};

/** The signed-in user's id. Throws if requireAuth did not run, rather than returning undefined. */
export function userIdOf(req: Request): string {
  if (!req.userId) throw unauthorized();
  return req.userId;
}
