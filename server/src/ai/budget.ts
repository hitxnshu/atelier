/**
 * The daily AI allowance, per person and for the whole server.
 *
 * WHY reserve before calling the model: checking "used < limit" and adding the real usage only
 * afterwards lets ten parallel requests all pass the check and overshoot the allowance several
 * times over. Each request first atomically reserves its worst case (its input estimate plus
 * max_tokens), is refused if the allowance was already gone before it, and then settles to the
 * real numbers. Overshoot is at most one request's reservation.
 *
 * WHY a server-wide cap as well: the per-person allowance is cheap to multiply with fresh
 * accounts. The server-wide counter (Redis, shared by every instance) bounds the bill.
 */
import { env } from '../config/env';
import { redis } from '../lib/redis';
import { AiUsage } from '../models/AiUsage';

export const today = () => new Date().toISOString().slice(0, 10);

/**
 * Tokens for this many characters of input, rounded up generously: English is about 4
 * characters a token, other scripts fewer. Plus the system prompt and tags.
 * Shortcut: an estimate, not a token count. Settling replaces it with the real figure.
 */
export const estimateTokens = (chars: number) => Math.ceil(chars / 3) + 200;

const globalKey = (date: string) => `ai:global:${date}`;

export interface Reservation {
  userId: string;
  date: string;
  tokens: number;
}

/** Reserves tokens, or says whose allowance is used up. */
export async function reserve(
  userId: string,
  tokens: number,
): Promise<Reservation | 'user' | 'server'> {
  const date = today();
  const row = await AiUsage.findOneAndUpdate(
    { userId, date },
    { $inc: { reservedTokens: tokens } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  const before =
    (row?.inputTokens ?? 0) + (row?.outputTokens ?? 0) + (row?.reservedTokens ?? 0) - tokens;
  const undoUser = () => AiUsage.updateOne({ userId, date }, { $inc: { reservedTokens: -tokens } });
  if (before >= env.AI_DAILY_TOKENS) {
    await undoUser();
    return 'user';
  }
  const key = globalKey(date);
  const total = await redis.incrBy(key, tokens);
  await redis.expire(key, 2 * 24 * 60 * 60);
  if (total - tokens >= env.AI_GLOBAL_DAILY_TOKENS) {
    await Promise.all([redis.decrBy(key, tokens), undoUser()]);
    return 'server';
  }
  return { userId, date, tokens };
}

/** Swaps the reservation for what was really used. */
export async function settle(r: Reservation, used: { input: number; output: number }) {
  await Promise.all([
    AiUsage.updateOne(
      { userId: r.userId, date: r.date },
      {
        $inc: {
          reservedTokens: -r.tokens,
          inputTokens: used.input,
          outputTokens: used.output,
          requests: 1,
        },
      },
    ),
    redis.incrBy(globalKey(r.date), used.input + used.output - r.tokens),
  ]);
}

/** Tokens this person has used today (reservations in flight not included). */
export async function usedToday(userId: string): Promise<number> {
  const row = await AiUsage.findOne({ userId, date: today() }).lean();
  return (row?.inputTokens ?? 0) + (row?.outputTokens ?? 0);
}
