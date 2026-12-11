import { z } from 'zod';
import { ROLES } from '../roles';
import { emailSchema } from './auth';

export const workspaceNameSchema = z.string().trim().min(1, 'Name your workspace').max(80);

export const createWorkspaceSchema = z.object({ name: workspaceNameSchema });
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const updateWorkspaceSchema = z.object({ name: workspaceNameSchema });
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

export const roleSchema = z.enum(ROLES);

export const addMemberSchema = z.object({
  email: emailSchema,
  role: roleSchema,
});
export type AddMemberInput = z.infer<typeof addMemberSchema>;

export const updateMemberSchema = z.object({ role: roleSchema });
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
