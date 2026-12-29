import type { AiAction, AiUsageDTO } from '@atelier/shared';
import type { Editor, JSONContent } from '@tiptap/react';
import { useState } from 'react';
import { Button } from '../design-system/Button';
import { Popover } from '../design-system/Popover';
import { toast } from '../design-system/Toast';
import type { AiState } from './useAiStream';

const count = new Intl.NumberFormat();

const paragraph = (text: string): JSONContent => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});

/** "- point" lines become a bulleted list under a "Summary" heading (h2: the title is the h1), at the top. */
export function insertSummary(editor: Editor, text: string) {
  const points = text
    .split('\n')
    .map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
    .filter(Boolean);
  if (!points.length) return;
  editor
    .chain()
    .insertContentAt(0, [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Summary' }] },
      {
        type: 'bulletList',
        content: points.map((p) => ({ type: 'listItem', content: [paragraph(p)] })),
      },
    ])
    .run();
}

/** Blank-line-separated paragraphs, added after the last block. */
export function insertContinuation(editor: Editor, text: string) {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
  if (!paragraphs.length) return;
  editor
    .chain()
    .insertContentAt(editor.state.doc.content.size, paragraphs.map(paragraph))
    .focus('end')
    .run();
}

const sparkle = (
  <svg aria-hidden viewBox="0 0 18 18" className="size-4" fill="none" stroke="currentColor">
    <path
      strokeWidth="1.5"
      strokeLinejoin="round"
      d="M9 2.5 10.4 7.6 15.5 9l-5.1 1.4L9 15.5l-1.4-5.1L2.5 9l5.1-1.4L9 2.5Z"
    />
  </svg>
);

interface MenuProps {
  usage: AiUsageDTO;
  busy: boolean;
  onRun: (action: AiAction) => void;
}

/** The AI button in the toolbar. Only rendered for people who may edit. */
export function AiMenu({ usage, busy, onRun }: MenuProps) {
  const [open, setOpen] = useState(false);
  const left = Math.max(0, usage.limit - usage.used);
  const pick = (action: AiAction) => {
    setOpen(false);
    onRun(action);
  };
  return (
    <Popover
      label="AI"
      align="start"
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1.5 rounded-control px-3 text-sm text-muted transition-colors hover:bg-line hover:text-ink"
        >
          {sparkle} AI
        </button>
      }
    >
      <div className="grid gap-1">
        <button
          type="button"
          disabled={busy || left === 0}
          onClick={() => pick('summarize')}
          className="rounded-control px-3 py-2.5 text-left transition-colors hover:bg-line disabled:opacity-50"
        >
          <span className="block text-sm font-medium">Summarize</span>
          <span className="block text-xs text-muted">
            A few bullet points about the whole document
          </span>
        </button>
        <button
          type="button"
          disabled={busy || left === 0}
          onClick={() => pick('continue')}
          className="rounded-control px-3 py-2.5 text-left transition-colors hover:bg-line disabled:opacity-50"
        >
          <span className="block text-sm font-medium">Continue writing</span>
          <span className="block text-xs text-muted">A paragraph or two in the same voice</span>
        </button>
      </div>
      <p className="mt-3 border-t border-line px-3 pt-3 font-mono text-[11px] text-muted">
        {count.format(usage.used)} of {count.format(usage.limit)} tokens today
        {left === 0 && ' · resets at midnight UTC'}
      </p>
      {usage.provider === 'gemini' && (
        // Google's free tier may use prompts to improve its products: people should know.
        <p className="mt-2 max-w-64 px-3 text-xs text-muted">
          Runs on Google Gemini. On Google&rsquo;s free tier, Google may use the document text to
          improve its products.
        </p>
      )}
    </Popover>
  );
}

interface ResultProps {
  ai: AiState & { run: (a: AiAction) => void; stop: () => void; reset: () => void };
  onInsert: () => void;
}

/** The answer as it streams in: a card for a summary, a ghost paragraph for continued text. */
export function AiResult({ ai, onInsert }: ResultProps) {
  if (!ai.action || ai.status === 'idle') return null;
  const summary = ai.action === 'summarize';
  const streaming = ai.status === 'streaming';
  const title = summary ? 'Summary' : 'Continue writing';
  return (
    <section
      aria-label={`AI: ${title}`}
      className={`pop my-6 rounded-card border p-5 shadow-soft backdrop-blur-xl ${
        summary ? 'border-line bg-surface/85' : 'border-dashed border-accent/40 bg-accent/5'
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <span className="text-accent">{sparkle}</span>
          {title}
        </h2>
        {streaming && (
          <span className="flex gap-1" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="size-1.5 animate-pulse rounded-full bg-accent motion-reduce:animate-none"
                style={{ animationDelay: `${i * 150}ms` }}
              />
            ))}
          </span>
        )}
      </div>
      {/* Announces the state only, not every word as it arrives. */}
      <p aria-live="polite" className="sr-only">
        {streaming
          ? 'Writing…'
          : ai.status === 'done'
            ? 'Done. Insert adds it to the document.'
            : ''}
      </p>
      {ai.text && (
        <div
          className={`mt-3 whitespace-pre-wrap ${
            summary
              ? 'text-sm leading-relaxed'
              : 'font-serif text-lg leading-relaxed text-muted italic'
          }`}
        >
          {ai.text}
        </div>
      )}
      {ai.status === 'error' && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {ai.error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {streaming ? (
          <Button size="sm" variant="secondary" onClick={ai.stop}>
            Stop
          </Button>
        ) : (
          <>
            {ai.text && (
              <Button size="sm" onClick={onInsert}>
                {summary ? 'Insert at top' : 'Insert'}
              </Button>
            )}
            {summary && ai.text && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(ai.text)
                    .then(() => toast.success('Copied.'))
                    .catch(() => toast.error('Could not copy.'))
                }
              >
                Copy
              </Button>
            )}
            {ai.action && (
              <Button size="sm" variant="secondary" onClick={() => ai.run(ai.action as AiAction)}>
                Try again
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={ai.reset}>
              {summary ? 'Dismiss' : 'Discard'}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
