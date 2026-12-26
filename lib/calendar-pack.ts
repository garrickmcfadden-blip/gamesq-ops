import type { AgendaEntry } from './agenda';
import { dayGap, localDay } from './calendar-day';

type Slot = Pick<AgendaEntry, 'day' | 'kind'>;

function plusDays(day: string, offset: number) {
  if (!day || localDay(day) !== day) throw new Error('Invalid calendar day');
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

// A task, an event and a recorded date on one day all produce the same
// public reminder. Never pass the original agenda rows to the serializer.
export function calendarWindow(today: string, entries: readonly Slot[]) {
  const first = plusDays(today, 1);
  const last = plusDays(today, 14);
  const days = new Set<string>();
  for (const {kind, day} of entries) {
    if (kind !== 'Task' && kind !== 'Event' && kind !== 'Recorded') continue;
    const gap = dayGap(today, day);
    if (gap >= 1 && gap <= 14) days.add(day);
  }
  return {first, last, days: [...days].sort()};
}

function nextWeekday(now: Date) {
  const today = localDay(now);
  if (!today) throw new Error('Invalid local date');
  let day = plusDays(today, now.getHours() >= 8 ? 1 : 0);
  while ([0, 6].includes(new Date(day + 'T12:00:00Z').getUTCDay())) day = plusDays(day, 1);
  return day;
}

// Only a generic series or a calendar day enters the required iCalendar
// UID. It is identical for everyone who exports that reminder. Floating
// local time keeps the review at 8 AM across daylight saving changes.
function calendar(days: string[], recurring: boolean, now: Date) {
  if (!days.length) throw new Error('No matching calendar dates');
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GAMESQ//Mission Control//EN'];
  for (const day of days) {
    const date = day.replaceAll('-', '');
    if (!/^\d{8}$/.test(date) || localDay(day) !== day) throw new Error('Invalid calendar day');
    lines.push(
      'BEGIN:VEVENT',
      'UID:review-' + (recurring ? 'weekdays' : date) + '@mission.gamesqlaw.com',
      'DTSTAMP:' + stamp,
      'DTSTART:' + date + 'T080000',
      'DURATION:PT5M',
      ...(recurring ? ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'] : []),
      'CLASS:PRIVATE',
      'TRANSP:TRANSPARENT',
      'SUMMARY:Review Mission Control',
      'DESCRIPTION:Check the agenda at https://mission.gamesqlaw.com/',
      'URL:https://mission.gamesqlaw.com/',
      'BEGIN:VALARM',
      recurring ? 'TRIGGER:PT0S' : 'TRIGGER:-P1D',
      'ACTION:DISPLAY',
      'DESCRIPTION:Review Mission Control',
      'END:VALARM',
      'END:VEVENT',
    );
  }
  return [...lines, 'END:VCALENDAR', ''].join('\r\n');
}

export function weekdayReview(now = new Date()) {
  return calendar([nextWeekday(now)], true, now);
}

export function agendaSnapshot(today: string, entries: readonly Slot[], now = new Date()) {
  return calendar(calendarWindow(today, entries).days, false, now);
}
