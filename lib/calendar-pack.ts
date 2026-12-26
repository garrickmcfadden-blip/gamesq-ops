import type { AgendaEntry } from './agenda';
import { dayGap, localDay } from './calendar-day';

type Slot = Pick<AgendaEntry, 'day' | 'kind'>;
const included = (kind: Slot['kind']) => kind === 'Task' || kind === 'Event' || kind === 'Recorded';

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
    if (!included(kind)) continue;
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

export type Snapshot = ReturnType<typeof calendarWindow>;
export type SavedSnapshot = Snapshot | 'invalid' | 'unavailable' | null;
export const storageKey = 'gamesq.calendar-window.v1';

// A browser profile can be shared. The one allowed record is a 14-day
// window and a sorted set of dates. Refuse timestamps, malformed dates,
// unexpected fields and unbounded data, including from another tab.
function decode(raw: string | null): SavedSnapshot {
  if (raw === null) return null;
  if (raw.length > 300) return 'invalid';
  try {
    const value = JSON.parse(raw);
    const { first, last, days } = value;
    const iso = (v: unknown): v is string =>
      typeof v === 'string' && v.length === 10 && localDay(v) === v;
    if (Object.keys(value).length !== 3 || !iso(first) || !iso(last) || dayGap(first, last) !== 13 ||
        !Array.isArray(days) || !days.length || days.length > 14 ||
        !days.every((day, i) => iso(day) && day >= first && day <= last && (!i || days[i-1] < day))) {
      return 'invalid';
    }
    return {first, last, days};
  } catch {
    return 'invalid';
  }
}

type LocalStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function snapshotStore(storage: () => LocalStorage) {
  return {
    read(): SavedSnapshot {
      try { return decode(storage().getItem(storageKey)); }
      catch { return 'unavailable'; }
    },
    write({first, last, days}: Snapshot) {
      try {
        const raw = JSON.stringify({first, last, days});
        if (decode(raw) === 'invalid') return false;
        storage().setItem(storageKey, raw);
        return true;
      } catch { return false; }
    },
    clear() {
      try { storage().removeItem(storageKey); return true; }
      catch { return false; }
    },
  };
}

export function compareSnapshot(saved: Snapshot, today: string, entries: readonly Slot[]) {
  const current = calendarWindow(today, entries);
  const within = (day: string) => day >= saved.first && day <= saved.last;
  const missing = current.days.filter(day => !saved.days.includes(day));
  const added = missing.filter(within);
  const outside = missing.filter(day => !within(day));
  const removed = saved.days.filter(day =>
    day >= current.first && day <= current.last && !current.days.includes(day));
  // Today may have been covered at export. Never generate a retroactive
  // reminder for it or flag elapsed dates as removed.
  const nowListed = entries.some(e => e.day === today && included(e.kind));
  const changedToday = within(today) && nowListed !== saved.days.includes(today);
  const status = saved.last < today ? 'expired' : saved.last === today ? 'ends today'
    : saved.first !== current.first ? 'shifted' : 'current';
  return {added, outside, removed, missing, changedToday, nowListed, status, current};
}

export function snapshotRepair(saved: Snapshot, today: string, entries: readonly Slot[], now = new Date()) {
  const {current, missing, removed} = compareSnapshot(saved, today, entries);
  // Removing an entry from the agenda cannot remove an imported event.
  // Preserve those requests to avoid duplicating them if a date returns.
  const record = {...current, days: [...current.days, ...removed].sort()};
  return {record, text: calendar(missing, false, now)};
}
