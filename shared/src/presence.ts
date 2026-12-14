/**
 * Presence colours. Each person gets one of 8 collaborator colours (CSS --cursor-1..8), always
 * the same one, derived from their user id. Shared so the server, which stamps presence, and
 * the client, which draws avatars and cursors, always agree.
 */
export const PRESENCE_COLORS = 8;

export function colorIndexFor(userId: string): number {
  let hash = 0;
  for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (hash % PRESENCE_COLORS) + 1;
}

/** What every client sees about a collaborator. Set by the server, never taken from a client. */
export interface PresenceUser {
  id: string;
  name: string;
  color: number;
}
