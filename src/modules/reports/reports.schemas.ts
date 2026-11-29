import { z } from 'zod';
import { HttpError } from '../../auth/http-error';

const querySchema = z.strictObject({ date: z.unknown().optional() });
const dateSchema = z.iso.date().refine(date => date >= '2000-01-01');

export function parseReportQuery(query: unknown) {
  const result = querySchema.safeParse(query);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(400, 'Unknown query parameter.', issue.code === 'unrecognized_keys' ? issue.keys[0] : undefined);
  }
  return result.data;
}

export function resolveReportDate(rawDate: unknown, today: string) {
  if (rawDate === undefined || rawDate === '') return today;
  const result = dateSchema.safeParse(rawDate);
  if (!result.success) throw new HttpError(400, 'Please enter a valid date.', 'date');
  if (result.data > today) throw new HttpError(400, 'Date cannot be in the future.', 'date');
  return result.data;
}
