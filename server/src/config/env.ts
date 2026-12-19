import { z } from 'zod';

const secret = z.string().min(32, 'must be at least 32 characters');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    // Checked here because the drivers print the whole value, password included, if it is malformed.
    MONGO_URI: z
      .string()
      .trim()
      .regex(/^mongodb(\+srv)?:\/\/\S+$/, 'must be a mongodb:// or mongodb+srv:// URL'),
    REDIS_URL: z
      .string()
      .trim()
      .pipe(z.url({ protocol: /^rediss?$/, error: 'must be a redis:// or rediss:// URL' })),
    JWT_ACCESS_SECRET: secret,
    JWT_REFRESH_SECRET: secret,
    CLIENT_ORIGIN: z.url(),
    // Not z.coerce.boolean(): that turns the string "false" into true.
    COOKIE_SECURE: z.enum(['true', 'false']).transform((v) => v === 'true'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    // Set by Render on every deploy. Reported by /api/health so a deploy can be confirmed.
    RENDER_GIT_COMMIT: z.string().optional(),
  })
  // Different secrets mean a refresh token can never be accepted as an access token.
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    message: 'JWT secrets must differ',
    path: ['JWT_REFRESH_SECRET'],
  })
  .refine((e) => e.NODE_ENV !== 'production' || e.COOKIE_SECURE, {
    message: 'must be true in production',
    path: ['COOKIE_SECURE'],
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Names and reasons only. Never print values: they are secrets.
  const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid environment:\n${problems.join('\n')}`);
}
export const env = parsed.data;
