// A stored date names a day, while a task timestamp names an instant.
// Keep date-only values independent of the browser's offset from UTC.
function validDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function localDay(value: string | Date | undefined): string | undefined {
  if (!value) return undefined;
  let date: Date;
  if (typeof value === 'string') {
    const day = value.slice(0, 10);
    if (!validDay(day)) return undefined;
    if (day === value) return day;
    const time = /^[T ]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d{1,6})?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(value.slice(10));
    if (!time) return undefined;
    const iso = value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
    date = new Date(iso);
    // Reject a browser-local time skipped during a daylight saving transition.
    if (!time[3] && (date.getHours() !== Number(time[1]) || date.getMinutes() !== Number(time[2]))) return undefined;
  } else {
    date = value;
  }
  if (!Number.isFinite(date.getTime())) return undefined;
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Subtract calendar ordinals, not elapsed hours across local midnights.
export function dayGap(from: string, to: string): number {
  if (!validDay(from) || !validDay(to)) return NaN;
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

export function taskUrgencyWeight(due: string, today: string): number {
  if (/^overdue\b/i.test(due)) return 100;
  if (/^today\b/i.test(due)) return 90;
  const legacy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(due);
  const day = localDay(legacy ? `${legacy[3]}-${legacy[1].padStart(2, '0')}-${legacy[2].padStart(2, '0')}` : due);
  if (!day) return 10;
  const diff = dayGap(today, day);
  if (!Number.isFinite(diff)) return 10;
  if (diff < 0) return 100;
  if (diff === 0) return 90;
  if (diff <= 3) return 80;
  if (diff <= 7) return 60;
  return 20;
}
