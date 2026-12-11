import { can, objectIdSchema, type Action, type Role } from '@atelier/shared';
import type { RequestHandler, Response } from 'express';
import { userIdOf } from '../auth/requireAuth';
import { forbidden, notFound } from '../lib/httpError';
import { DocumentModel, type DocumentDoc } from '../models/Document';
import { Workspace, type WorkspaceDoc } from '../models/Workspace';

export const roleOf = (ws: WorkspaceDoc, userId: string): Role | null =>
  ws.members.find((m) => m.userId.equals(userId))?.role ?? null;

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

/** For routes with :id = document id. The role comes from the document's workspace. */
export const requireDocumentRole =
  (action: Action): RequestHandler =>
  async (req, res, next) => {
    const document = await DocumentModel.findById(objectIdSchema.parse(req.params.id));
    if (!document) throw notFound('Document');
    save(res, { ...(await authorize(document.workspaceId, userIdOf(req), action)), document });
    next();
  };
