/**
 * Shapes of JSON the API returns. The server maps Mongoose documents to
 * these so internal fields (passwordHash, ydocState, __v) never leak.
 */
import type { Role } from './roles';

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
