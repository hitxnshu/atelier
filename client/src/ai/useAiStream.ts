import type { AiAction, AiStreamEvent } from '@atelier/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiStream } from '../api/client';

export interface AiState {
  action: AiAction | null;
  status: 'idle' | 'streaming' | 'done' | 'error';
  text: string;
  error: string | null;
}

const idle: AiState = { action: null, status: 'idle', text: '', error: null };

/** Splits a server-sent-events buffer into complete events, returning the unfinished rest. */
export function parseEvents(buffer: string): { events: AiStreamEvent[]; rest: string } {
  const frames = buffer.split('\n\n');
  const rest = frames.pop() ?? '';
  const events: AiStreamEvent[] = [];
  for (const frame of frames) {
    let event = '';
    let data = '';
    for (const line of frame.split('\n')) {
      if (line.startsWith('event: ')) event = line.slice(7);
      else if (line.startsWith('data: ')) data += line.slice(6);
    }
    try {
      events.push({ event, data: JSON.parse(data) } as AiStreamEvent);
    } catch {
      // A malformed frame is skipped rather than ending the stream.
    }
  }
  return { events, rest };
}

/** Runs one AI action at a time for a document, streaming the answer into `text`. */
export function useAiStream(documentId: string, onFinished?: () => void) {
  const [state, setState] = useState<AiState>(idle);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(
    async (action: AiAction) => {
      controller.current?.abort();
      const current = new AbortController();
      controller.current = current;
      setState({ action, status: 'streaming', text: '', error: null });
      try {
        const res = await apiStream(`/documents/${documentId}/ai`, { action }, current.signal);
        const reader = (res.body as ReadableStream<Uint8Array>).getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const parsed = parseEvents(buffer + decoder.decode(value, { stream: true }));
          buffer = parsed.rest;
          for (const e of parsed.events) {
            if (e.event === 'delta') setState((s) => ({ ...s, text: s.text + e.data.text }));
            else if (e.event === 'done') setState((s) => ({ ...s, status: 'done' }));
            else if (e.event === 'error')
              setState((s) => ({ ...s, status: 'error', error: e.data.message }));
          }
        }
        // The stream ended without a final event (for example a dropped connection).
        setState((s) =>
          s.status === 'streaming'
            ? { ...s, status: 'error', error: 'The answer was cut off. Try again.' }
            : s,
        );
      } catch (e) {
        if (current.signal.aborted) return; // stopped on purpose; stop() already set the state
        setState((s) => ({ ...s, status: 'error', error: (e as Error).message }));
      } finally {
        if (controller.current === current) controller.current = null;
        onFinished?.();
      }
    },
    [documentId, onFinished],
  );

  /** Stops the answer where it is. What arrived so far stays, so it can still be inserted. */
  const stop = useCallback(() => {
    controller.current?.abort();
    setState((s) => (s.status === 'streaming' ? { ...s, status: 'done' } : s));
  }, []);

  const reset = useCallback(() => {
    controller.current?.abort();
    setState(idle);
  }, []);

  return { ...state, run, stop, reset };
}
