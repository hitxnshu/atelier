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
  'document:share',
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
  'document:share': 'owner',
};

export function can(role: Role | null | undefined, action: Action): boolean {
  if (!role) return false; // non-members can do nothing
  return ROLE_RANK[role] >= ROLE_RANK[MIN_ROLE[action]];
}

/** Roles a share link can grant. Never owner: only an owner makes owners, by email. */
export const SHARE_ROLES = ['editor', 'commenter', 'viewer'] as const;
export type ShareRole = (typeof SHARE_ROLES)[number];

/**
 * A person's access to one document. `guest` means it came only from a share link, not from
 * being a member of the workspace.
 */
export interface DocumentAccess {
  role: Role;
  guest: boolean;
}

/**
 * WHY guests are capped: a share link opens one document, not the workspace. A guest may read,
 * edit or comment at their link's role, but never delete the document or share it further.
 */
const GUEST_ACTIONS: readonly Action[] = ['document:read', 'document:update', 'document:comment'];

export function canOnDocument(access: DocumentAccess | null | undefined, action: Action): boolean {
  if (!access) return false;
  if (access.guest && !GUEST_ACTIONS.includes(action)) return false;
  return can(access.role, action);
}

/** The stronger of two roles, so a member who also joined by link keeps the better one. */
export const maxRole = (a: Role | null, b: Role | null): Role | null =>
  !a ? b : !b ? a : ROLE_RANK[a] >= ROLE_RANK[b] ? a : b;
