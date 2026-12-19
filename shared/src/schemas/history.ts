import { z } from 'zod';

/** A manual "Save version". The label is optional; auto versions have none. */
export const createVersionSchema = z.object({
  label: z.string().trim().max(80).optional(),
});
export type CreateVersionInput = z.input<typeof createVersionSchema>;
