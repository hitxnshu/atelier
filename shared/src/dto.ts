/**
 * Shapes of JSON the API returns. The server maps Mongoose documents to
 * these so internal fields (passwordHash, ydocState, __v) never leak.
 */
import type { Role, ShareRole } from './roles';

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface AuthResponse {
  user: UserDTO;
  accessToken: string;
}

export interface MemberDTO {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

export interface WorkspaceDTO {
  id: string;
  name: string;
  /** The calling user's role in this workspace. */
  role: Role;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentDTO {
  id: string;
  workspaceId: string;
  title: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    /** Field-level validation messages, keyed by field path. */
    fields?: Record<string, string>;
  };
}

export interface ShareLinkDTO {
  id: string;
  role: ShareRole;
  expiresAt: string | null;
  createdAt: string;
  /** How many people joined through this link. */
  joined: number;
}

/** What someone sees before joining through a link. */
export interface ShareInviteDTO {
  documentTitle: string;
  role: ShareRole;
  /** True if they can already open the document, as a member or an earlier guest. */
  alreadyHasAccess: boolean;
}

export interface SharedDocumentDTO extends DocumentDTO {
  role: Role;
}

/** How a version came to exist. `restore` is the safety copy taken just before a restore. */
export type VersionKind = 'auto' | 'manual' | 'restore';

/** One point in a document's history. The document state itself is fetched separately. */
export interface VersionDTO {
  id: string;
  kind: VersionKind;
  label: string | null;
  createdAt: string;
  /** Who saved it (manual) or whose change triggered it (auto, restore). */
  createdBy: { id: string; name: string } | null;
  /** Everyone who changed the document since the previous version. */
  authors: { id: string; name: string }[];
  /** Characters of plain text: total, and added/removed since the previous version. */
  stats: { chars: number; added: number; removed: number };
}

export interface PersonDTO {
  id: string;
  name: string;
}

export interface CommentDTO {
  id: string;
  documentId: string;
  parentId: string | null;
  author: PersonDTO;
  text: string;
  mentions: PersonDTO[];
  /** Yjs relative positions (JSON); null for replies and document-level comments. */
  anchor: { anchor: unknown; head: unknown } | null;
  quote: string | null;
  resolvedAt: string | null;
  editedAt: string | null;
  createdAt: string;
}

export type NotificationType = 'mention' | 'reply';

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  documentId: string;
  documentTitle: string;
  commentId: string;
  actor: PersonDTO;
  /** The start of the comment, so the list makes sense without opening it. */
  excerpt: string;
  createdAt: string;
  readAt: string | null;
}
