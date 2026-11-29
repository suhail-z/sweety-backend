import { z } from 'zod';
import { HttpError } from '../../auth/http-error';

const integer = z.string().regex(/^[1-9][0-9]*$/).transform(Number);
const querySchema = z.strictObject({
  page: integer.pipe(z.number().int().max(2_147_483_647)).optional(),
  limit: integer.pipe(z.number().int().max(50)).optional(),
  search: z.string().trim().max(100).refine(value => !value.includes('\0')).optional(),
});

export function parsePatientList(query: unknown) {
  const result = querySchema.safeParse(query);
  if (!result.success) throw new HttpError(400, 'Invalid patient list filters.');
  const { page = 1, limit = 10, search = '' } = result.data;
  return { page, limit, search };
}
