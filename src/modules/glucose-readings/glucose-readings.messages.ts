import { dailyLimit, maximumRangeDays, maximumValue, minimumValue, readingSlots, type ReadingSlot } from './glucose-readings.constants';

export const messages = {
  dailyLimit: `You can add only ${dailyLimit} readings per day.`,
  duplicate: (slot: ReadingSlot) => `You already have an ${readingSlots[slot]} reading for this date.`,
  missing: 'Reading not found.',
  body: 'Provide a JSON object.',
  unknown: 'Unknown field.',
  emptyUpdate: 'Provide at least one field to update.',
  date: 'Enter a valid date in YYYY-MM-DD format.',
  future: 'Reading date cannot be in the future.',
  slot: 'Select a valid reading slot.',
  requiredValue: 'Enter a glucose reading.',
  value: `Enter a glucose reading between ${minimumValue} and ${maximumValue} mg/dL.`,
  filters: 'Provide both from and to to filter by date.',
  rangeOrder: 'Start date must be on or before end date.',
  rangeLimit: `Date range cannot exceed ${maximumRangeDays} days.`,
  page: 'Enter a page number between 1 and 2147483647.',
  pageSize: 'Select a page size of 10 or 20.',
};
