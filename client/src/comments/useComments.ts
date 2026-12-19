import { COMMENTS_CHANGED_SIGNAL, type CommentDTO } from '@atelier/shared';
import type { HocuspocusProvider } from '@hocuspocus/provider';
import { useEffect, useMemo } from 'react';
import { useQuery } from '../api/useQuery';

export interface Thread {
  comment: CommentDTO;
  replies: CommentDTO[];
}

/**
 * The document's comment threads, kept current while the page is open.
 *
 * WHY a signal and a refetch: the server only says "comments changed" over the document's live
 * connection (no text), and each page then asks the REST API, which checks access as usual.
 */
export function useComments(documentId: string, provider: HocuspocusProvider | null) {
  const { data, error, reload } = useQuery<{ comments: CommentDTO[] }>(
    `/documents/${documentId}/comments`,
  );

  useEffect(() => {
    if (!provider) return;
    const onSignal = ({ payload }: { payload: string }) => {
      if (payload === COMMENTS_CHANGED_SIGNAL) reload();
    };
    // Signals sent while we were offline are lost, so refetch after every reconnect too.
    const onSynced = ({ state }: { state: boolean }) => state && reload();
    provider.on('stateless', onSignal);
    provider.on('synced', onSynced);
    return () => {
      provider.off('stateless', onSignal);
      provider.off('synced', onSynced);
    };
  }, [provider, reload]);

  const threads = useMemo(() => {
    const list = data?.comments ?? [];
    const byId = new Map<string, Thread>();
    for (const c of list) if (!c.parentId) byId.set(c.id, { comment: c, replies: [] });
    for (const c of list) if (c.parentId) byId.get(c.parentId)?.replies.push(c);
    return [...byId.values()];
  }, [data]);

  return { threads, loaded: !!data, error, reload };
}
