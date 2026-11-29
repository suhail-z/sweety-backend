import { HttpError } from '../../auth/http-error';
import type { ReadingSlot } from './glucose-readings.constants';
import { messages } from './glucose-readings.messages';

export class ReadingError extends HttpError {
  constructor(status: number, readonly code: string, message: string, readonly field?: string) {
    super(status, message);
  }
}

export class InvalidReading extends ReadingError {
  constructor(message: string, field?: string) {
    super(400, 'VALIDATION_ERROR', message, field);
  }
}

export class ReadingNotFound extends ReadingError {
  constructor() {
    super(404, 'READING_NOT_FOUND', messages.missing);
  }
}

export class DailyLimitReached extends ReadingError {
  constructor() {
    super(409, 'DAILY_LIMIT_REACHED', messages.dailyLimit, 'readingDate');
  }
}

export class DuplicateSlot extends ReadingError {
  constructor(slot: ReadingSlot) {
    super(409, 'DUPLICATE_SLOT', messages.duplicate(slot), 'slot');
  }
}

export function rethrowWriteError(error: unknown, slot: ReadingSlot): never {
  if (typeof error === 'object' && error && 'code' in error && error.code === '23505'
    && 'constraint' in error && error.constraint === 'glucose_readings_one_per_slot_per_day') {
    throw new DuplicateSlot(slot);
  }
  throw error;
}
