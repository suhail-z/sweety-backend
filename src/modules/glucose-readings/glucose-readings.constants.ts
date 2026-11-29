export const readingSlots = {
  MORNING_FASTING: 'Morning fasting',
  AFTER_BREAKFAST: 'After breakfast',
  AFTER_LUNCH: 'After lunch',
  AFTER_DINNER: 'After dinner',
} as const;

export type ReadingSlot = keyof typeof readingSlots;
export const slotOrder = Object.keys(readingSlots) as ReadingSlot[];
export const dailyLimit = slotOrder.length;
export const minimumValue = 40;
export const maximumValue = 600;
export const maximumRangeDays = 366;
