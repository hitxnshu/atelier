/**
 * The one place that talks to Claude. Routes call streamCompletion(); tests replace it with a
 * test double through setClaudeForTests(), so no test ever calls the real API.
 */
import Anthropic from '@anthropic-ai/sdk';
import { env } from '../config/env';

export const MODEL = 'claude-opus-5-5';

export interface CompletionRequest {
  system: string;
  prompt: string;
  maxTokens: number;
  signal: AbortSignal;
}

export interface CompletionResult {
  inputTokens: number;
  outputTokens: number;
  /** 'aborted' when the person stopped it (or left) before the end. */
  stopReason: string;
  model: string;
}

export type StreamCompletion = (
  request: CompletionRequest,
  onText: (text: string) => void,
) => Promise<CompletionResult>;

let testDouble: StreamCompletion | null = null;
/** Tests only: replaces Claude with a fake. Pass null to restore. */
export function setClaudeForTests(fake: StreamCompletion | null) {
  testDouble = fake;
}

export const aiEnabled = () =>
  testDouble !== null ||
  env.ANTHROPIC_API_KEY !== undefined ||
  (env.AI_LOCAL_SIGNIN && env.NODE_ENV === 'development');

let client: Anthropic | null = null;

const real: StreamCompletion = async ({ system, prompt, maxTokens, signal }, onText) => {
  // With no key, the SDK finds this machine's `ant auth login` sign-in (development only).
  client ??= env.ANTHROPIC_API_KEY
    ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
    : new Anthropic();
  // Usage arrives at the start (input) and end (output) of the stream; kept as it comes, so a
  // stopped request still counts the tokens it used.
  const usage = { input: 0, output: 0 };
  const stream = client.beta.messages.stream(
    {
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: prompt }],
      // Short writing tasks: low effort keeps the wait and the cost down. Thinking stays adaptive.
      output_config: { effort: 'low' },
      // If Claude declines on a safety check, the API retries on a suitable fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    },
    { signal },
  );
  stream.on('streamEvent', (event) => {
    if (event.type === 'message_start') usage.input = event.message.usage.input_tokens;
    if (event.type === 'message_delta') usage.output = event.usage.output_tokens;
  });
  stream.on('text', (text) => onText(text));
  try {
    const message = await stream.finalMessage();
    const u = message.usage;
    return {
      inputTokens:
        u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
      outputTokens: u.output_tokens,
      stopReason: message.stop_reason ?? 'end_turn',
      model: message.model,
    };
  } catch (err) {
    if (signal.aborted)
      return {
        inputTokens: usage.input,
        outputTokens: usage.output,
        stopReason: 'aborted',
        model: MODEL,
      };
    throw err;
  }
};

export const streamCompletion: StreamCompletion = (request, onText) =>
  (testDouble ?? real)(request, onText);
