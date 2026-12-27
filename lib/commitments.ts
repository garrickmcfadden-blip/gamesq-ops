import { dayGap, localDay } from './calendar-day';
import { isOpenMatter } from './open-matter';
import type { EventItem, Matter, Task } from './types';

type Common = {
  id: string;
  client: string;
  title: string;
  day?: string;
  at?: number;
};

export type TaskCommitment = Common & {
  kind: 'task';
  matterId: string;
  owner: string;
  lateDays?: number;
};
export type EventCommitment = Common & {
  kind: 'event';
  matterId?: string;
  timing: 'next' | 'earlier' | 'scheduled';
};
export type Commitment = TaskCommitment | EventCommitment;

function timing(value: string | undefined) {
  if (!value) return {};
  const legacy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const day = localDay(legacy ? legacy[3] + '-' + legacy[1].padStart(2, '0') + '-' + legacy[2].padStart(2, '0') : value);
  if (!day || legacy || day === value) return { day };
  const at = Date.parse(value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
  return { day, at };
}

function chronological(a: Commitment, b: Commitment) {
  return (a.at ?? Infinity) - (b.at ?? Infinity) || a.client.localeCompare(b.client) || a.title.localeCompare(b.title);
}

// The schedule contains recorded events and tasks only. A date on the case
// file never becomes an appointment, and an elapsed event never becomes a task.
export function commitmentsForToday(
  matters: readonly Matter[], tasks: readonly Task[], events: readonly EventItem[],
  today: string, now: number,
) {
  const clients = new Map(matters.filter(isOpenMatter).map(m => [m.id, m.client || m.title]));
  const schedule: Commitment[] = [];
  const overdue: TaskCommitment[] = [];
  for (const task of tasks) {
    if (task.status === 'done' || !clients.has(task.matterId)) continue;
    const { day, at } = timing(task.due);
    const row: TaskCommitment = {
      id: task.id, title: task.title, matterId: task.matterId, kind: 'task',
      client: clients.get(task.matterId)!, owner: task.owner?.trim() || 'Unassigned', day, at,
    };
    if (day && day < today) overdue.push({ ...row, lateDays: dayGap(day, today) });
    else if (day === today || (!day && /^today\b/i.test(task.due))) schedule.push(row);
    else if (!day && /^overdue\b/i.test(task.due)) overdue.push(row);
  }

  const minute = Math.floor(now / 60_000) * 60_000;
  const earlier: EventCommitment[] = [];
  for (const event of events) {
    const { day, at } = timing(event.startsAt);
    if (day !== today || (event.matterId && !clients.has(event.matterId))) continue;
    const passed = at !== undefined && at < minute;
    const row: EventCommitment = {
      id: event.id, title: event.title, matterId: event.matterId, kind: 'event',
      client: event.matterId ? clients.get(event.matterId)! : 'Firm calendar',
      day, at, timing: passed ? 'earlier' : 'scheduled',
    };
    if (passed) earlier.push(row);
    else schedule.push(row);
  }
  schedule.sort(chronological);
  const next = schedule.find((item): item is EventCommitment => item.kind === 'event' && item.at !== undefined);
  if (next) next.timing = 'next';
  overdue.sort((a, b) => (b.lateDays ?? 0) - (a.lateDays ?? 0) || chronological(a, b));
  return { schedule: schedule.concat(earlier.sort(chronological)), overdue };
}
