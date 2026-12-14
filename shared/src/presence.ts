/**
 * Presence colours. Each person gets one of 8 collaborator colours (CSS --cursor-1..8), always
 * the same one, derived from their user id. Shared so the server, which stamps presence, and
 * the client, which draws avatars and cursors, always agree.
 */
export const PRESENCE_COLORS = 8;

/** Light-theme values of --cursor-1..8 (client/src/styles/tokens.css). Keep the two in step. */
const SLOT_HEX = [
  '#b5654a',
  '#5f7f6b',
  '#5b77a0',
  '#8b6a9c',
  '#a88238',
  '#4f8488',
  '#b06479',
  '#7a7650',
] as const;

export function colorIndexFor(userId: string): number {
  let hash = 0;
  for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (hash % PRESENCE_COLORS) + 1;
}

/** What every client sees about a collaborator. Set by the server, never taken from a client. */
export interface PresenceUser {
  id: string;
  name: string;
  /** 1..8, picks the theme-aware CSS colour --cursor-N. */
  slot: number;
  /**
   * WHY a hex string as well: the TipTap cursor plugin skips any user whose `color` is not a
   * string, and its caret extension replaces anything but `#rrggbb` with transparent.
   */
  color: string;
}

export function presenceUserFor(id: string, name: string): PresenceUser {
  const slot = colorIndexFor(id);
  return { id, name, slot, color: SLOT_HEX[slot - 1] ?? SLOT_HEX[0] };
}
