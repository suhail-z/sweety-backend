export function calendarDate(timeZone?: string, now = new Date()) {
  if (!timeZone) return now.toISOString().slice(0, 10);
  try {
    const formatter = new Intl.DateTimeFormat('en', {
      timeZone, calendar: 'iso8601', numberingSystem: 'latn',
      year: 'numeric', month: '2-digit', day: '2-digit',
    });
    const parts = formatter.formatToParts(now);
    const part = (type: string) => parts.find(entry => entry.type === type)!.value;
    return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
  } catch (error) {
    if (error instanceof RangeError) return now.toISOString().slice(0, 10);
    throw error;
  }
}

export function todayInAppTimezone(timeZone?: string) {
  return calendarDate(timeZone || process.env.APP_TIMEZONE || 'UTC');
}
