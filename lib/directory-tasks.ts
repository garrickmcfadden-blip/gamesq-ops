import { localDay, taskUrgencyWeight } from './calendar-day';
import type { Task } from './types';

const priority = { critical: 4, high: 3, medium: 2, low: 1 };

function taskTiming(task: Task, today: string) {
  const due = task.due;
  const legacy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(due);
  const day = localDay(legacy ? `${legacy[3]}-${legacy[1].padStart(2, '0')}-${legacy[2].padStart(2, '0')}` : due);
  const time = day && !legacy && day !== due
    ? Date.parse(due.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'))
    : undefined;
  return { task, day, time, urgency: taskUrgencyWeight(due, today) };
}

export type DirectoryTask = ReturnType<typeof taskTiming> & { count: number };

// Within the same urgency group show the earliest commitment. A date alone
// carries no time of day, so a timed appointment on that day goes first.
function precedes(a: ReturnType<typeof taskTiming>, b: DirectoryTask) {
  if (a.urgency !== b.urgency) return a.urgency > b.urgency;
  if (a.day !== b.day) return (a.day ?? 'z') < (b.day ?? 'z');
  if (a.time !== b.time) return (a.time ?? Infinity) < (b.time ?? Infinity);
  return priority[a.task.priority] > priority[b.task.priority];
}

export function directoryTasks(tasks: readonly Task[], today: string) {
  const index = new Map<string, DirectoryTask>();
  for (const task of tasks) {
    if (task.status === 'done') continue;
    const candidate = taskTiming(task, today);
    const existing = index.get(task.matterId);
    if (!existing || precedes(candidate, existing)) {
      index.set(task.matterId, { ...candidate, count: (existing?.count ?? 0) + 1 });
    } else {
      existing.count += 1;
    }
  }
  return index;
}
