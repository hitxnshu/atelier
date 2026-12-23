import { describe, expect, test } from 'vitest';
import { parseEvents } from './useAiStream';

describe('parseEvents', () => {
  test('splits complete frames and keeps the unfinished rest', () => {
    const { events, rest } = parseEvents(
      'event: delta\ndata: {"text":"Hel"}\n\nevent: delta\ndata: {"text":"lo"}\n\nevent: do',
    );
    expect(events).toEqual([
      { event: 'delta', data: { text: 'Hel' } },
      { event: 'delta', data: { text: 'lo' } },
    ]);
    expect(rest).toBe('event: do');
  });

  test('a frame split across chunks is parsed once it is complete', () => {
    const first = parseEvents('event: done\ndata: {"inputTo');
    expect(first.events).toEqual([]);
    const second = parseEvents(first.rest + 'kens":5,"outputTokens":2}\n\n');
    expect(second.events).toEqual([{ event: 'done', data: { inputTokens: 5, outputTokens: 2 } }]);
    expect(second.rest).toBe('');
  });

  test('a malformed frame is skipped, not fatal', () => {
    const { events } = parseEvents(
      'event: delta\ndata: {broken\n\nevent: error\ndata: {"message":"x"}\n\n',
    );
    expect(events).toEqual([{ event: 'error', data: { message: 'x' } }]);
  });
});
