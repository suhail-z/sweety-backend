export type ReadingSlot =
  | "MORNING_FASTING"
  | "AFTER_BREAKFAST"
  | "AFTER_LUNCH"
  | "AFTER_DINNER";

export interface GlucoseReading {
  id: string;
  userId: string;
  readingDate: string; // YYYY-MM-DD
  slot: ReadingSlot;
  valueMgDl: number;
  createdAt: Date;
  updatedAt: Date;
}
