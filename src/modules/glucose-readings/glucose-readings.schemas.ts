import { z } from 'zod';
import { maximumValue, minimumValue, slotOrder } from './glucose-readings.constants';
import { InvalidReading, ReadingNotFound } from './glucose-readings.errors';
import { messages } from './glucose-readings.messages';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dateSchema = z.iso.date(messages.date).refine(value => !value.startsWith('0000-'), messages.date);
const readingSchema = z.strictObject({
  readingDate: dateSchema,
  slot: z.enum(slotOrder, messages.slot),
  valueMgDl: z.number({ error: issue => issue.input === undefined ? messages.requiredValue : messages.value })
    .int(messages.value).min(minimumValue, messages.value).max(maximumValue, messages.value),
}, messages.body);

export type ReadingInput = z.infer<typeof readingSchema>;

export function validateId(id: string) {
  if (!uuid.test(id)) throw new ReadingNotFound();
  return id.toLowerCase();
}

export function validateBody(body: unknown, partial: false, today: () => string): ReadingInput;
export function validateBody(body: unknown, partial: true, today: () => string): Partial<ReadingInput>;
export function validateBody(body: unknown, partial: boolean, today: () => string) {
  const schema = readingSchema.extend({
    readingDate: dateSchema.pipe(z.string().refine(date => date <= today(), messages.future)),
  });
  const result = (partial ? schema.partial() : schema).safeParse(body === undefined ? {} : body);
  if (!result.success) {
    const unknown = result.error.issues.find(issue => issue.code === 'unrecognized_keys');
    if (unknown) throw new InvalidReading(messages.unknown, unknown.keys[0]);
    const issue = result.error.issues[0];
    throw new InvalidReading(issue.message, issue.path[0]?.toString());
  }
  if (partial && Object.keys(result.data).length === 0) throw new InvalidReading(messages.emptyUpdate);
  return result.data;
}

const pageNumber = z.string().regex(/^[1-9][0-9]*$/)
  .transform(Number).pipe(z.number().int().max(2_147_483_647));
const pageSizeValue = z.enum(['10', '20']).transform(Number);

const pagination = { page: z.unknown().optional(), pageSize: z.unknown().optional(), search: z.unknown().optional() };
const filters = z.union([
  z.strictObject({ from: z.unknown(), to: z.unknown(), ...pagination }),
  z.strictObject({ history: z.literal('true').optional(), ...pagination }),
]);

function filterDate(value: unknown, field: string) {
  const result = dateSchema.safeParse(value);
  if (!result.success) throw new InvalidReading(messages.date, field);
  return result.data;
}

export function validateFilters(query: unknown) {
  const result = filters.safeParse(query);
  if (!result.success) throw new InvalidReading(messages.filters);
  const page = pageNumber.safeParse(result.data.page ?? '1');
  if (!page.success) throw new InvalidReading(messages.page, 'page');
  const pageSize = pageSizeValue.safeParse(result.data.pageSize ?? '10');
  if (!pageSize.success) throw new InvalidReading(messages.pageSize, 'pageSize');
  const search = z.string().trim().max(100).safeParse(result.data.search ?? '');
  if (!search.success) throw new InvalidReading('Enter up to 100 characters.', 'search');
  const paging = { page: page.data, pageSize: pageSize.data, search: search.data };
  if (!('from' in result.data)) {
    return { from: null, to: null, ...paging } as const;
  }
  return {
    from: filterDate(result.data.from, 'from'),
    to: filterDate(result.data.to, 'to'),
    ...paging,
  } as const;
}
