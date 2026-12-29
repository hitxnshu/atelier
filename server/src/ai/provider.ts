/**
 * Which model the AI features use. Routes call streamCompletion(); tests replace the model with
 * a test double through setModelForTests(), so no test ever calls a real API.
 *
 * WHY a provider setting: Claude is the intended model, but it is billed per request. Gemini has
 * a free tier, which keeps a portfolio demo running at no cost. Both sit behind the same
 * interface, so permissions, the token reservation and the streaming are the same either way.
 */
import { env } from '../config/env';
import { claudeCompletion } from './claude';
import { geminiCompletion } from './gemini';

export interface CompletionRequest {
  system: string;
  prompt: string;
  maxTokens: number;
  signal: AbortSignal;
}

export interface CompletionResult {
  inputTokens: number;
  outputTokens: number;
  /** 'aborted' when the person stopped it (or left) before the end; 'refusal' on a safety stop. */
  stopReason: string;
  model: string;
}

export type StreamCompletion = (
  request: CompletionRequest,
  onText: (text: string) => void,
) => Promise<CompletionResult>;

export type ProviderName = 'claude' | 'gemini';

let testDouble: StreamCompletion | null = null;
/** Tests only: replaces the model with a fake. Pass null to restore. */
export function setModelForTests(fake: StreamCompletion | null) {
  testDouble = fake;
}

const claudeReady = () =>
  env.ANTHROPIC_API_KEY !== undefined || (env.AI_LOCAL_SIGNIN && env.NODE_ENV === 'development');

/**
 * AI_PROVIDER when set (and its key is there); otherwise Claude if it has credentials, then
 * Gemini. Null means AI is off.
 */
export function activeProvider(): ProviderName | null {
  if (env.AI_PROVIDER === 'claude') return claudeReady() ? 'claude' : null;
  if (env.AI_PROVIDER === 'gemini') return env.GEMINI_API_KEY ? 'gemini' : null;
  if (claudeReady()) return 'claude';
  if (env.GEMINI_API_KEY) return 'gemini';
  return null;
}

export const aiEnabled = () => testDouble !== null || activeProvider() !== null;

export const streamCompletion: StreamCompletion = (request, onText) => {
  if (testDouble) return testDouble(request, onText);
  const provider = activeProvider();
  if (provider === 'claude') return claudeCompletion(request, onText);
  if (provider === 'gemini') return geminiCompletion(request, onText);
  throw new Error('AI is not configured');
};
