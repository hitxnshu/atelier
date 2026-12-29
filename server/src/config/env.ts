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
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    // Names this process in logs and cross-instance messages. Random when unset.
    INSTANCE_ID: z
      .string()
      .regex(/^[\w.-]{1,40}$/)
      .optional(),
    // Sync open documents between server instances through Redis (Hocuspocus Redis extension).
    // Off for a single instance: it would only add Redis traffic on every edit.
    COLLAB_REDIS: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    // Optional: without a key the AI features are switched off, not broken.
    ANTHROPIC_API_KEY: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || undefined), // an empty value (as compose passes) means "not set"
    // Optional: Google Gemini, which has a free tier. Same handling as the Claude key.
    GEMINI_API_KEY: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || undefined),
    // Shortcut: the default is the model that worked on a free key on 2026-12-30.
    GEMINI_MODEL: z
      .string()
      .regex(/^[\w.-]{1,60}$/)
      .default('gemini-3.5-flash-lite'),
    // Which model AI uses. Unset: Claude if it has credentials, otherwise Gemini.
    AI_PROVIDER: z
      .enum(['claude', 'gemini', ''])
      .optional()
      .transform((v) => v || undefined),
    // Development only: use this machine's `ant auth login` sign-in instead of an API key.
    AI_LOCAL_SIGNIN: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    // Each person's daily AI allowance in tokens (input + output). A setting, not a measurement.
    AI_DAILY_TOKENS: z.coerce.number().int().positive().default(50_000),
    // Everyone together, per UTC day: the ceiling on the bill however many accounts exist.
    AI_GLOBAL_DAILY_TOKENS: z.coerce.number().int().positive().default(2_000_000),
  })
  // Different secrets mean a refresh token can never be accepted as an access token.
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    message: 'JWT secrets must differ',
    path: ['JWT_REFRESH_SECRET'],
  })
  // A deployed server must use its own key, never a developer's personal sign-in.
  .refine((e) => e.NODE_ENV !== 'production' || !e.AI_LOCAL_SIGNIN, {
    message: 'is for local development only',
    path: ['AI_LOCAL_SIGNIN'],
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
