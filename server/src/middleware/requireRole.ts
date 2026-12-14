import {
  can,
  canOnDocument,
  maxRole,
  objectIdSchema,
  type Action,
  type DocumentAccess,
  type Role,
} from '@atelier/shared';
import type { RequestHandler, Response } from 'express';
import { userIdOf } from '../auth/requireAuth';
import { forbidden, notFound } from '../lib/httpError';
import { DocumentModel, type DocumentDoc } from '../models/Document';
import { Workspace, type WorkspaceDoc } from '../models/Workspace';

export const roleOf = (ws: WorkspaceDoc, userId: string): Role | null =>
  ws.members.find((m) => m.userId.equals(userId))?.role ?? null;

/**
 * Access to one document: the stronger of the workspace role and any share-link (guest) role.
 * Used by REST and by the collaboration server, so both always agree.
 */
export function documentAccessOf(
  doc: DocumentDoc,
  workspace: WorkspaceDoc | null,
  userId: string,
): DocumentAccess | null {
  const member = workspace ? roleOf(workspace, userId) : null;
  const guest = doc.guests.find((g) => g.userId.equals(userId))?.role ?? null;
  const role = maxRole(member, guest);
  // guest is true only when the link is the sole source of access.
  return role ? { role, guest: !member } : null;
}

async function authorize(workspaceId: unknown, userId: string, action: Action) {
  const workspace = await Workspace.findById(workspaceId);
  if (!workspace) throw notFound('Workspace');
  const role = roleOf(workspace, userId);
  if (!role || !can(role, action)) throw forbidden();
  return { workspace, role };
}

interface Access {
  workspace: WorkspaceDoc;
  role: Role;
  document?: DocumentDoc;
  /** True when the access comes only from a share link. */
  guest?: boolean;
}
const save = (res: Response, access: Access) => {
  res.locals.access = access;
};

/** What the role middleware loaded. Throws if a route forgot it, so it fails closed. */
export function accessOf(res: Response): Access {
  const access = res.locals.access as Access | undefined;
  if (!access) throw new Error('Route is missing its role middleware');
  return access;
}

/** For routes with :id = workspace id. */
export const requireWorkspaceRole =
  (action: Action): RequestHandler =>
  async (req, res, next) => {
    const id = objectIdSchema.parse(req.params.id);
    save(res, await authorize(id, userIdOf(req), action));
    next();
  };

/** For routes with :id = document id. Workspace members and share-link guests both count. */
export const requireDocumentRole =
  (action: Action): RequestHandler =>
  async (req, res, next) => {
    const document = await DocumentModel.findById(objectIdSchema.parse(req.params.id));
    if (!document) throw notFound('Document');
    const workspace = await Workspace.findById(document.workspaceId);
    if (!workspace) throw notFound('Document');
    const access = documentAccessOf(document, workspace, userIdOf(req));
    if (!access || !canOnDocument(access, action)) throw forbidden();
    save(res, { workspace, document, ...access });
    next();
  };
