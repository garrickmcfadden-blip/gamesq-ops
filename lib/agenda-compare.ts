import type { AgendaEntry } from './agenda';
import { localDay } from './calendar-day';
import { dueKey } from './task-saves';

export type AgendaChange = {
  key: string;
  kind: 'added' | 'updated' | 'removed';
  before?: AgendaEntry;
  after?: AgendaEntry;
};

// A date without a time is valid. A supplied time must identify one instant,
// even during a daylight-saving transition. Keep the database's microseconds.
function instant(value: AgendaEntry['time']) {
  if (value === undefined) return undefined;
  const match = typeof value === 'string' &&
    /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2})(:\d{2}(?:\.\d{1,6})?)?(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(value);
  if (!match) throw new Error('Agenda time needs a valid timestamp with an explicit offset.');
  try {
    return dueKey(match[1] + (match[2] ?? ':00') + match[3]);
  } catch {
    throw new Error('Agenda time could not be verified.');
  }
}

function index(entries: readonly AgendaEntry[]) {
  const result = new Map<string, {entry: AgendaEntry; time?: string}>();
  for (const entry of entries) {
    if (!entry || typeof entry.key !== 'string' || !entry.key.trim()) throw new Error('Missing agenda key.');
    if (result.has(entry.key)) throw new Error('Duplicate agenda key.');
    if (typeof entry.day !== 'string' || localDay(entry.day) !== entry.day) throw new Error('Invalid agenda day.');
    if (!['Task', 'Event', 'Recorded', 'Target'].includes(entry.kind) ||
        typeof entry.label !== 'string' || typeof entry.client !== 'string' ||
        [entry.owner, entry.matter, entry.taskId].some(v => v !== undefined && typeof v !== 'string')) {
      throw new Error('Agenda fields could not be verified.');
    }
    result.set(entry.key, {entry, time: instant(entry.time)});
  }
  return result;
}

const fields = ['day', 'label', 'owner', 'kind', 'matter', 'client', 'taskId'] as const;
function earliest({before, after}: AgendaChange) {
  if (!before) return after!.day;
  return after && after.day < before.day ? after.day : before.day;
}

export function compareAgenda(loaded: readonly AgendaEntry[], current: readonly AgendaEntry[]): AgendaChange[] {
  // Validate both inputs, including items present on just one side.
  const previous = index(loaded);
  const latest = index(current);
  const changes: AgendaChange[] = [];
  for (const [key, {entry: before, time}] of previous) {
    const next = latest.get(key);
    if (!next) {
      changes.push({key, kind: 'removed', before});
    } else if (time !== next.time || fields.some(field => before[field] !== next.entry[field])) {
      changes.push({key, kind: 'updated', before, after: next.entry});
    }
  }
  for (const [key, {entry: after}] of latest) {
    if (!previous.has(key)) changes.push({key, kind: 'added', after});
  }
  return changes.sort((a, b) => earliest(a).localeCompare(earliest(b)) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
