import type { ReadingSlot } from '../modules/glucose-readings/glucose-readings.constants';

export type { ReadingSlot };

export interface GlucoseReading {
  id: string;
  readingDate: string; // YYYY-MM-DD
  slot: ReadingSlot;
  valueMgDl: number;
  createdAt: Date;
  updatedAt: Date;
}
