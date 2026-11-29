import type { Pool, PoolClient } from 'pg';
import { transaction } from '../../db/pool';
import type { GlucoseReading } from '../../types/glucose-reading';
import { dailyLimit, maximumRangeDays, readingSlots, slotOrder } from './glucose-readings.constants';
import { DailyLimitReached, DuplicateSlot, InvalidReading, ReadingNotFound, rethrowWriteError } from './glucose-readings.errors';
import { messages } from './glucose-readings.messages';
import * as repository from './glucose-readings.repository';
import { validateBody, validateFilters, validateId, type ReadingInput } from './glucose-readings.schemas';

const millisecondsPerDay = 86_400_000;

function present(reading: GlucoseReading) {
  return { ...reading, slotLabel: readingSlots[reading.slot] };
}

async function checkConflicts(db: Pool | PoolClient, userId: string, input: ReadingInput, excludedId?: string) {
  const usedSlots = await repository.slotsOnDate(db, userId, input.readingDate, excludedId);
  if (usedSlots.length >= dailyLimit) throw new DailyLimitReached();
  if (usedSlots.includes(input.slot)) throw new DuplicateSlot(input.slot);
}

export function createReadingsService(pool: Pool, today: (timeZone?: string) => string) {
  return {
    async create(userId: string, body: unknown, timeZone?: string) {
      const input = validateBody(body, false, () => today(timeZone));
      await checkConflicts(pool, userId, input);
      try {
        return present(await repository.insert(pool, userId, input));
      } catch (error) {
        rethrowWriteError(error, input.slot);
      }
    },

    async list(userId: string, query: unknown) {
      const filters = validateFilters(query);
      const { from, to } = filters;
      if (filters.singleDate) {
        const rows = await repository.listOnDate(pool, userId, from);
        const availableSlots = slotOrder.filter(slot => !rows.some(row => row.slot === slot));
        return { data: rows.map(present), meta: { count: rows.length, availableSlots } };
      }
      if (from > to) throw new InvalidReading(messages.rangeOrder, 'from');
      if (Date.parse(to) - Date.parse(from) >= maximumRangeDays * millisecondsPerDay) {
        throw new InvalidReading(messages.rangeLimit, 'to');
      }
      const { page, pageSize } = filters;
      const { readings, total } = await repository.listPage(pool, userId, from, to, pageSize, (page - 1) * pageSize);
      return {
        data: readings.map(present),
        meta: { count: readings.length, page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },

    async get(userId: string, rawId: string) {
      const reading = await repository.find(pool, userId, validateId(rawId));
      if (!reading) throw new ReadingNotFound();
      return present(reading);
    },

    async update(userId: string, rawId: string, body: unknown, timeZone?: string) {
      const id = validateId(rawId);
      return transaction(pool, async client => {
        const existing = await repository.find(client, userId, id, true);
        if (!existing) throw new ReadingNotFound();

        const input = validateBody(body, true, () => today(timeZone));
        const merged = { ...existing, ...input };
        const changedSlot = merged.readingDate !== existing.readingDate || merged.slot !== existing.slot;
        if (!changedSlot && merged.valueMgDl === existing.valueMgDl) return present(existing);

        if (changedSlot) await checkConflicts(client, userId, merged, id);
        try {
          return present(await repository.update(client, userId, id, merged));
        } catch (error) {
          rethrowWriteError(error, merged.slot);
        }
      });
    },

    async remove(userId: string, rawId: string) {
      if (!await repository.remove(pool, userId, validateId(rawId))) throw new ReadingNotFound();
    },
  };
}
