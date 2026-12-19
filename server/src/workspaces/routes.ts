import {
  addMemberSchema,
  createWorkspaceSchema,
  objectIdSchema,
  updateMemberSchema,
  updateWorkspaceSchema,
  type MemberDTO,
  type Role,
  type WorkspaceDTO,
} from '@atelier/shared';
import { Router, type RequestHandler } from 'express';
import { createMemberAddLimiter } from '../auth/rateLimits';
import { userIdOf } from '../auth/requireAuth';
import { revokeCollab } from '../collab/revoke';
import { HttpError, conflict, notFound } from '../lib/httpError';
import { accessOf, requireWorkspaceRole as role, roleOf } from '../middleware/requireRole';
import { DocumentModel } from '../models/Document';
import { ShareLink } from '../models/ShareLink';
import { User } from '../models/User';
import { Workspace, type WorkspaceDoc } from '../models/Workspace';

/** Ids of every document in a workspace, for closing editor connections. */
async function documentIdsOf(ws: WorkspaceDoc): Promise<string[]> {
  const docs = await DocumentModel.find({ workspaceId: ws._id }).select('_id');
  return docs.map((d) => String(d._id));
}

const toDTO = (ws: WorkspaceDoc, callerRole: Role): WorkspaceDTO => ({
  id: ws.id as string,
  name: ws.name,
  role: callerRole,
  memberCount: ws.members.length,
  createdAt: ws.createdAt.toISOString(),
  updatedAt: ws.updatedAt.toISOString(),
});

async function listMembers(ws: WorkspaceDoc): Promise<MemberDTO[]> {
  const users = await User.find({ _id: { $in: ws.members.map((m) => m.userId) } });
  return ws.members.flatMap((m) => {
    const u = users.find((user) => m.userId.equals(user._id));
    return u ? [{ userId: u.id as string, name: u.name, email: u.email, role: m.role }] : [];
  });
}

function findMember(ws: WorkspaceDoc, rawId: unknown) {
  const userId = objectIdSchema.parse(rawId);
  const member = ws.members.find((m) => m.userId.equals(userId));
  if (!member) throw notFound('Member');
  return member;
}

/** A workspace with no owner could never be managed again. */
function assertNotLastOwner(ws: WorkspaceDoc, memberRole: Role) {
  if (memberRole === 'owner' && ws.members.filter((m) => m.role === 'owner').length === 1)
    throw conflict('A workspace needs at least one owner');
}

export const workspaceRoutes = Router();

// Created on first use: the Redis-backed store talks to Redis as soon as it exists.
let memberAddLimiter: RequestHandler | null = null;
const limitMemberAdds: RequestHandler = (req, res, next) =>
  (memberAddLimiter ??= createMemberAddLimiter())(req, res, next);

workspaceRoutes.get('/', async (req, res) => {
  const userId = userIdOf(req);
  const found = await Workspace.find({ 'members.userId': userId }).sort({ updatedAt: -1 });
  res.json({
    workspaces: found.flatMap((ws) => {
      const r = roleOf(ws, userId);
      return r ? [toDTO(ws, r)] : [];
    }),
  });
});

workspaceRoutes.post('/', async (req, res) => {
  const { name } = createWorkspaceSchema.parse(req.body);
  const ws = await Workspace.create({ name, members: [{ userId: userIdOf(req), role: 'owner' }] });
  res.status(201).json({ workspace: toDTO(ws, 'owner') });
});

workspaceRoutes.get('/:id', role('workspace:read'), (_req, res) => {
  const a = accessOf(res);
  res.json({ workspace: toDTO(a.workspace, a.role) });
});

workspaceRoutes.patch('/:id', role('workspace:update'), async (req, res) => {
  const a = accessOf(res);
  a.workspace.name = updateWorkspaceSchema.parse(req.body).name;
  await a.workspace.save();
  res.json({ workspace: toDTO(a.workspace, a.role) });
});

workspaceRoutes.delete('/:id', role('workspace:delete'), async (_req, res) => {
  const { workspace } = accessOf(res);
  const ids = await documentIdsOf(workspace);
  await DocumentModel.deleteMany({ workspaceId: workspace._id });
  await ShareLink.deleteMany({ documentId: { $in: ids } });
  await workspace.deleteOne();
  revokeCollab(ids);
  res.status(204).end();
});

workspaceRoutes.get('/:id/members', role('members:read'), async (_req, res) => {
  res.json({ members: await listMembers(accessOf(res).workspace) });
});

workspaceRoutes.post('/:id/members', limitMemberAdds, role('members:manage'), async (req, res) => {
  const { workspace } = accessOf(res);
  const input = addMemberSchema.parse(req.body);
  const user = await User.findOne({ email: input.email });
  if (!user) throw new HttpError(404, 'user_not_found', 'No account uses that email');
  if (roleOf(workspace, user.id as string)) throw conflict('They are already a member');
  workspace.members.push({ userId: user._id, role: input.role });
  await workspace.save();
  // A member's access comes only from their role, so share-link entries in this workspace go.
  // Any editor they have open reconnects with the member role.
  const ids = await documentIdsOf(workspace);
  await DocumentModel.updateMany(
    { workspaceId: workspace._id },
    { $pull: { guests: { userId: user._id } } },
  );
  revokeCollab(ids, [String(user._id)]);
  res.status(201).json({ members: await listMembers(workspace) });
});

workspaceRoutes.patch('/:id/members/:userId', role('members:manage'), async (req, res) => {
  const { workspace } = accessOf(res);
  const input = updateMemberSchema.parse(req.body);
  const member = findMember(workspace, req.params.userId);
  if (input.role !== 'owner') assertNotLastOwner(workspace, member.role);
  const changed = member.role !== input.role;
  member.role = input.role;
  await workspace.save();
  // Reconnecting re-checks access, so open editors pick up the new role at once.
  if (changed) revokeCollab(await documentIdsOf(workspace), [String(member.userId)]);
  res.json({ members: await listMembers(workspace) });
});

workspaceRoutes.delete('/:id/members/:userId', role('members:manage'), async (req, res) => {
  const { workspace } = accessOf(res);
  const member = findMember(workspace, req.params.userId);
  assertNotLastOwner(workspace, member.role);
  workspace.members.splice(workspace.members.indexOf(member), 1);
  await workspace.save();
  revokeCollab(await documentIdsOf(workspace), [String(member.userId)]);
  res.status(204).end();
});
