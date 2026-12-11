import { z } from 'zod';

/** A MongoDB ObjectId as a 24-char hex string. Validated before hitting the DB. */
export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
