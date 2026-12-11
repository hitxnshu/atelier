import { z } from 'zod';

export const documentTitleSchema = z.string().trim().max(200);

export const createDocumentSchema = z.object({
  // Empty title is allowed; the UI shows "Untitled".
  title: documentTitleSchema.optional().default(''),
});
export type CreateDocumentInput = z.input<typeof createDocumentSchema>;

export const updateDocumentSchema = z.object({ title: documentTitleSchema });
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;
