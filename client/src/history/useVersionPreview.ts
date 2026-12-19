import type { VersionDTO } from '@atelier/shared';
import { useEffect, useState } from 'react';
import { api } from '../api/client';

/**
 * The version being previewed and its saved state. Waits 150ms after the last change, so
 * dragging the scrubber doesn't fetch every version it passes.
 */
export function useVersionPreview(documentId: string) {
  const [selected, setSelected] = useState<VersionDTO | null>(null);
  const [state, setState] = useState<{ id: string; bytes: Uint8Array } | null>(null);

  useEffect(() => {
    if (!selected) return;
    let current = true;
    const timer = setTimeout(() => {
      api<{ state: string }>(`/documents/${documentId}/versions/${selected.id}`).then(
        (res) => {
          if (!current) return;
          const bytes = Uint8Array.from(atob(res.state), (c) => c.charCodeAt(0));
          setState({ id: selected.id, bytes });
        },
        () => current && setSelected(null),
      );
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [documentId, selected]);

  // Only the state that belongs to the selected version; never a stale one.
  const bytes = selected && state?.id === selected.id ? state.bytes : null;
  return { selected, select: setSelected, bytes };
}
