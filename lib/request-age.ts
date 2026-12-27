import { dayGap, localDay } from './calendar-day';
import type { WaitingItem } from './types';

// waiting_items.age_label is TEXT. Only an entire tagged first line has date
// semantics. A prior unstructured label remains intact after the newline, even
// when the date changes or is cleared. A record creation time is not a request.
const dateTag = /^Requested · (\d{4}-\d{2}-\d{2})(?:\n([\s\S]*))?$/;
const valid = (day: string) => day >= '0001-01-01' && localDay(day) === day;

export function readRequestDate(age?: string) {
  const value = typeof age === 'string' ? age : '';
  const match = dateTag.exec(value);
  if (match && valid(match[1])) return { day: match[1], previous: match[2] || '' };
  return { day: '', previous: value };
}

export function setRequestDate(age: string, day: string) {
  const { previous } = readRequestDate(age);
  if (!day) return previous;
  if (!valid(day)) throw new Error('Check the request date.');
  return 'Requested · ' + day + (previous ? '\n' + previous : '');
}

export function requestDays(age: string | undefined, today: string) {
  const { day } = readRequestDate(age);
  return day && valid(today) && day <= today ? dayGap(day, today) : undefined;
}

const dayText = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export function requestAgeLabel(age: string | undefined, today: string) {
  const { day, previous } = readRequestDate(age);
  if (!day) return 'Request date unknown' + (previous.trim() ? ' · Recorded label “' + previous + '”' : '');
  const label = dayText.format(new Date(day + 'T12:00:00Z'));
  const days = requestDays(age, today);
  if (days === undefined) return 'Check request date · ' + label;
  const ageText = days === 0 ? 'Today' : days + (days === 1 ? ' day' : ' days');
  return 'Requested ' + label + ' · ' + ageText;
}

export type WaitingFields = Omit<WaitingItem, 'id' | 'matterId'>;
export function sameWaitingFields(a: WaitingFields, b: WaitingFields) {
  return a.subject === b.subject && a.waitingOn === b.waitingOn && a.age === b.age && a.next === b.next;
}

// Unknown items stay visible for verification without inflating the late count.
export function waitingAges(items: WaitingItem[], today: string) {
  const over: { item: WaitingItem; days: number }[] = [];
  const unknown: WaitingItem[] = [];
  for (const item of items) {
    const days = requestDays(item.age, today);
    if (days === undefined) unknown.push(item);
    else if (days > 7) over.push({ item, days });
  }
  over.sort((a,b) => b.days - a.days || a.item.id.localeCompare(b.item.id));
  return { over: over.map(row => row.item), unknown };
}
