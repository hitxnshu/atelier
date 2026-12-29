/** The Google Gemini provider. Chosen through ./provider. */
import { FinishReason, GoogleGenAI, ThinkingLevel } from '@google/genai';
import { env } from '../config/env';
import type { StreamCompletion } from './provider';

/** Finish reasons that mean Gemini's safety or content filters stopped the answer. */
const BLOCKED = new Set<string>([
  FinishReason.SAFETY,
  FinishReason.RECITATION,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
]);

let client: GoogleGenAI | null = null;

export const geminiCompletion: StreamCompletion = async (
  { system, prompt, maxTokens, signal },
  onText,
) => {
  client ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const model = env.GEMINI_MODEL;
  // Usage comes with the chunks; kept as it comes, so a stopped request still counts what it used.
  const usage = { input: 0, output: 0 };
  let finish: string | undefined;
  let blocked = false;
  try {
    const stream = await client.models.generateContentStream({
      model,
      contents: prompt,
      config: {
        systemInstruction: system,
        // The limit includes thinking. Short writing tasks: low thinking keeps the wait down.
        maxOutputTokens: maxTokens,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        // Client-side only: Google still bills (or counts) what was generated before the stop.
        abortSignal: signal,
      },
    });
    for await (const chunk of stream) {
      const u = chunk.usageMetadata;
      if (u) {
        usage.input = u.promptTokenCount ?? usage.input;
        // Thinking tokens are billed as output.
        usage.output = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
      }
      if (chunk.promptFeedback?.blockReason) blocked = true;
      finish = chunk.candidates?.[0]?.finishReason ?? finish;
      const text = chunk.text;
      if (text) onText(text);
    }
  } catch (err) {
    if (signal.aborted)
      return {
        inputTokens: usage.input,
        outputTokens: usage.output,
        stopReason: 'aborted',
        model,
      };
    throw err;
  }
  return {
    inputTokens: usage.input,
    outputTokens: usage.output,
    stopReason: blocked || (finish && BLOCKED.has(finish)) ? 'refusal' : (finish ?? 'STOP'),
    model,
  };
};
