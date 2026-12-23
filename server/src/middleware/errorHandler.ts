import type { ApiErrorBody } from '@atelier/shared';
import type { ErrorRequestHandler } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { HttpError } from '../lib/httpError';
import { logger } from '../lib/logger';

function toHttpError(err: unknown): HttpError | null {
  if (err instanceof HttpError) return err;
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const i of err.issues) fields[i.path.join('.') || 'body'] ??= i.message;
    return new HttpError(400, 'validation', 'Please check the highlighted fields', fields);
  }
  // Two requests saved the same document at once (optimistic concurrency).
  if (err instanceof mongoose.Error.VersionError)
    return new HttpError(409, 'conflict', 'Someone else just changed this. Try again.');
  // Errors from express.json(): malformed JSON (400) or body too large (413).
  const status = (err as { status?: unknown } | null)?.status;
  if (status === 400 || status === 413)
    return new HttpError(status, 'bad_request', 'The request body is not valid');
  return null;
}

// Express recognises error handlers by their four arguments.
export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const known = toHttpError(err);
  // The stack goes to the log (with the request id, via req.log); the client gets a generic line.
  if (!known) (req.log ?? logger).error({ err }, 'unhandled error');
  const e = known ?? new HttpError(500, 'internal', 'Something went wrong');
  const body: ApiErrorBody = {
    error: { code: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}) },
  };
  res.status(e.status).json(body);
};
