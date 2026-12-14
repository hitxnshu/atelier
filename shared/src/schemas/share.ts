import { z } from 'zod';
import { SHARE_ROLES } from '../roles';

export const createShareLinkSchema = z.object({
  role: z.enum(SHARE_ROLES),
  // null means the link never expires
  expiresInDays: z
    .union([z.literal(1), z.literal(7), z.literal(30)])
    .nullable()
    .default(null),
});
export type CreateShareLinkInput = z.input<typeof createShareLinkSchema>;

/** 32 random bytes in base64url: exactly 43 characters. Checked before any database lookup. */
export const shareTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Invalid link');
