import type { NotificationDTO } from '@atelier/shared';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/client';
import { Avatar } from '../design-system/Avatar';
import { Button } from '../design-system/Button';
import { Popover } from '../design-system/Popover';

/** Shortcut: the unread count is polled, not pushed. Every 30s, and when the window regains focus. */
const POLL_MS = 30_000;

const at = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface Inbox {
  notifications: NotificationDTO[];
  unread: number;
}

export function NotificationBell() {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  const load = useCallback(() => {
    // A failed poll keeps the last list; the next one tries again.
    api<Inbox>('/notifications').then(setInbox, () => {});
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);
    addEventListener('focus', load);
    return () => {
      clearInterval(timer);
      removeEventListener('focus', load);
    };
  }, [load]);

  async function markRead(body: { ids: string[] } | { all: true }) {
    await api('/notifications/read', { method: 'POST', body }).catch(() => {});
    load();
  }

  function openOne(n: NotificationDTO) {
    setOpen(false);
    if (!n.readAt) void markRead({ ids: [n.id] });
    void navigate(`/app/d/${n.documentId}?comment=${n.commentId}`);
  }

  const unread = inbox?.unread ?? 0;
  return (
    <Popover
      label="Notifications"
      side="bottom"
      align="start"
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) load();
      }}
      trigger={
        <button
          type="button"
          aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
          className="relative grid size-10 shrink-0 place-items-center rounded-control text-muted transition-colors hover:bg-line hover:text-ink"
        >
          <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor">
            <path
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M6 9a6 6 0 1 1 12 0c0 4.5 1.5 6 2 7H4c.5-1 2-2.5 2-7Zm4 10a2 2 0 0 0 4 0"
            />
          </svg>
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[10px] leading-none text-on-accent"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>
      }
    >
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl tracking-tight">Notifications</h2>
        {unread > 0 && (
          <Button variant="ghost" size="sm" onClick={() => void markRead({ all: true })}>
            Mark all read
          </Button>
        )}
      </div>
      {inbox && inbox.notifications.length === 0 && (
        <p className="mt-3 text-sm text-muted">
          Nothing yet. When someone mentions you or replies to your comment, it shows up here.
        </p>
      )}
      <ul className="mt-3 grid gap-1">
        {inbox?.notifications.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => openOne(n)}
              className="flex w-full items-start gap-3 rounded-control px-2 py-2.5 text-left transition-colors hover:bg-line"
            >
              <Avatar id={n.actor.id} name={n.actor.name} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm">
                  <strong className="font-medium">{n.actor.name}</strong>{' '}
                  {n.type === 'mention' ? 'mentioned you in' : 'replied to your comment in'}{' '}
                  <strong className="font-medium">{n.documentTitle || 'Untitled'}</strong>
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted">“{n.excerpt}”</span>
                <time dateTime={n.createdAt} className="mt-0.5 block text-xs text-muted">
                  {at.format(new Date(n.createdAt))}
                </time>
              </span>
              {!n.readAt && (
                <span className="mt-2 size-2 shrink-0 rounded-full bg-accent">
                  <span className="sr-only">Unread</span>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </Popover>
  );
}
