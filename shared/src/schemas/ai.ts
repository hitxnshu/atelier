import { z } from 'zod';

export const AI_ACTIONS = ['summarize', 'continue'] as const;
export type AiAction = (typeof AI_ACTIONS)[number];

/** The client says only what to do. The server reads the text itself, from the live document. */
export const aiRequestSchema = z.object({ action: z.enum(AI_ACTIONS) }).strict();

/** Documents longer than this are refused rather than silently cut short. */
export const MAX_AI_CHARS = 60_000;

export interface AiUsageDTO {
  enabled: boolean;
  /** Which model answers, so the menu can say where the text goes. Null when AI is off. */
  provider: 'claude' | 'gemini' | null;
  /** Tokens (input + output) used today, UTC. */
  used: number;
  limit: number;
}

/** Server-sent events from POST /documents/:id/ai. */
export type AiStreamEvent =
  | { event: 'delta'; data: { text: string } }
  | { event: 'done'; data: { inputTokens: number; outputTokens: number } }
  | { event: 'error'; data: { message: string } };
