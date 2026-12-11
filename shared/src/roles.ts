/**
 * Roles and the permission matrix.
 *
 * WHY this lives in /shared: the SERVER uses `can()` to enforce every rule.
 * The client imports the same function only to hide buttons the user could
 * not use anyway. Hiding a button is a UX nicety, never a security control.
 */
export const ROLES = ['owner', 'editor', 'commenter', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

/** Higher number = more power. Used to compare roles ("Editor or above"). */
export const ROLE_RANK: Record<Role, number> = {
  viewer: 0,
  commenter: 1,
  editor: 2,
  owner: 3,
};

export const ACTIONS = [
  'workspace:read',
  'workspace:update',
  'workspace:delete',
  'members:read',
  'members:manage',
  'document:read',
  'document:create',
  'document:update',
  'document:delete',
  'document:comment',
] as const;
export type Action = (typeof ACTIONS)[number];

/** The lowest role allowed to perform each action. */
const MIN_ROLE: Record<Action, Role> = {
  'workspace:read': 'viewer',
  'workspace:update': 'owner',
  'workspace:delete': 'owner',
  'members:read': 'viewer',
  'members:manage': 'owner',
  'document:read': 'viewer',
  'document:create': 'editor',
  'document:update': 'editor',
  'document:delete': 'editor',
  'document:comment': 'commenter',
};

export function can(role: Role | null | undefined, action: Action): boolean {
  if (!role) return false; // non-members can do nothing
  return ROLE_RANK[role] >= ROLE_RANK[MIN_ROLE[action]];
}
