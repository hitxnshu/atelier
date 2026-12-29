/**
 * Choosing the AI provider, and reading Gemini's stream. The Gemini SDK is replaced by a fake:
 * no test calls a real API.
 */
import { env } from '../src/config/env';

interface FakeChunk {
  text?: string;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
  candidates?: { finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

let chunks: FakeChunk[] = [];
let lastParams: { model: string; config: { abortSignal?: AbortSignal } } | null = null;
/** Throws this after the chunks, if set (stands in for an abort or a network failure). */
let failAfter: Error | null = null;

jest.mock('@google/genai', () => {
  const actual = jest.requireActual('@google/genai');
  return {
    ...actual,
    GoogleGenAI: jest.fn().mockImplementation(() => ({
      models: {
        generateContentStream: async (params: typeof lastParams) => {
          lastParams = params;
          return (async function* () {
            for (const c of chunks) yield c;
            if (failAfter) throw failAfter;
          })();
        },
      },
    })),
  };
});

// Imported after the mock is registered.
import { activeProvider, aiEnabled } from '../src/ai/provider';
import { geminiCompletion } from '../src/ai/gemini';

// Keys unset at start may be missing from env entirely, so each one is put back explicitly.
const saved = {
  ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
  GEMINI_API_KEY: env.GEMINI_API_KEY,
  AI_PROVIDER: env.AI_PROVIDER,
  AI_LOCAL_SIGNIN: env.AI_LOCAL_SIGNIN,
};
afterEach(() => {
  Object.assign(env, saved);
  chunks = [];
  failAfter = null;
  lastParams = null;
});

const request = (signal = new AbortController().signal) => ({
  system: 'sys',
  prompt: 'doc',
  maxTokens: 100,
  signal,
});

describe('activeProvider', () => {
  test('off without any key', () => {
    expect(activeProvider()).toBeNull();
    expect(aiEnabled()).toBe(false);
  });

  test('Gemini when only its key is set', () => {
    env.GEMINI_API_KEY = 'g';
    expect(activeProvider()).toBe('gemini');
    expect(aiEnabled()).toBe(true);
  });

  test('Claude first when both keys are set, unless AI_PROVIDER says otherwise', () => {
    env.GEMINI_API_KEY = 'g';
    env.ANTHROPIC_API_KEY = 'a';
    expect(activeProvider()).toBe('claude');
    env.AI_PROVIDER = 'gemini';
    expect(activeProvider()).toBe('gemini');
  });

  test('a chosen provider without its key means off, not a silent switch', () => {
    env.ANTHROPIC_API_KEY = 'a';
    env.AI_PROVIDER = 'gemini';
    expect(activeProvider()).toBeNull();
    env.AI_PROVIDER = 'claude';
    env.ANTHROPIC_API_KEY = undefined;
    env.GEMINI_API_KEY = 'g';
    expect(activeProvider()).toBeNull();
  });
});

describe('geminiCompletion', () => {
  beforeEach(() => {
    env.GEMINI_API_KEY = 'g';
  });

  test('streams the text and counts thinking as output', async () => {
    chunks = [
      { text: 'Hel', usageMetadata: { promptTokenCount: 40 } },
      {
        text: 'lo',
        usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 5, thoughtsTokenCount: 7 },
        candidates: [{ finishReason: 'STOP' }],
      },
    ];
    const out: string[] = [];
    const result = await geminiCompletion(request(), (t) => out.push(t));
    expect(out.join('')).toBe('Hello');
    expect(result).toEqual({
      inputTokens: 40,
      outputTokens: 12,
      stopReason: 'STOP',
      model: env.GEMINI_MODEL,
    });
    expect(lastParams?.model).toBe(env.GEMINI_MODEL);
    expect(lastParams?.config.abortSignal).toBeDefined();
  });

  test('a safety stop or a blocked prompt is reported as a refusal', async () => {
    chunks = [{ candidates: [{ finishReason: 'SAFETY' }] }];
    expect((await geminiCompletion(request(), () => {})).stopReason).toBe('refusal');
    chunks = [{ promptFeedback: { blockReason: 'OTHER' } }];
    expect((await geminiCompletion(request(), () => {})).stopReason).toBe('refusal');
  });

  test('a stopped request returns the usage seen so far', async () => {
    const controller = new AbortController();
    chunks = [{ text: 'Part', usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 4 } }];
    failAfter = new Error('aborted');
    controller.abort();
    const result = await geminiCompletion(request(controller.signal), () => {});
    expect(result).toMatchObject({ inputTokens: 30, outputTokens: 4, stopReason: 'aborted' });
  });

  test('other failures are passed on to the route', async () => {
    failAfter = Object.assign(new Error('quota'), { status: 429 });
    await expect(geminiCompletion(request(), () => {})).rejects.toMatchObject({ status: 429 });
  });
});
