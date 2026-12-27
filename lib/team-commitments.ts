import { taskKey } from './task-saves';
import type { Task } from './types';

export type TeamTaskChange =
  | { kind: 'New'; after: Task; before?: never }
  | { kind: 'Missing'; before: Task; after?: never }
  | { kind: 'Completed' | 'Reopened' | 'Changed'; before: Task; after: Task };

export type TeamTaskReview = {
  changes: TeamTaskChange[];
  issue?: 'missing' | 'unknown-file';
};

// The task table stores timestamptz. An unspecified offset is unsafe to
// interpret in a browser. taskKey also preserves Postgres microseconds.
function index(tasks: readonly Task[]) {
  const rows = new Map<string, { task: Task; key: string }>();
  for (const task of tasks) {
    if (!task || rows.has(task.id)) throw new Error('Missing or duplicate task.');
    if (task.due !== 'No due date' && !/(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(task.due)) {
      throw new Error('Task has no time zone.');
    }
    rows.set(task.id, { task, key: taskKey(task) });
  }
  return rows;
}

export function compareTeamTasks(
  loaded: readonly Task[], saved: readonly Task[], knownFiles: ReadonlySet<string>,
): TeamTaskReview {
  const previous = index(loaded);
  const current = index(saved);
  const changes: TeamTaskChange[] = [];
  for (const [id, { task: before, key }] of previous) {
    const row = current.get(id);
    if (!row) {
      changes.push({ kind: 'Missing', before });
    } else if (row.key !== key) {
      const after = row.task;
      const kind = before.status !== 'done' && after.status === 'done' ? 'Completed'
        : before.status === 'done' && after.status !== 'done' ? 'Reopened' : 'Changed';
      changes.push({ kind, before, after });
    }
  }
  for (const [id, { task: after }] of current) {
    if (!previous.has(id)) changes.push({ kind: 'New', after });
  }
  // A missing row could mean a deletion or lost access. A task on a new
  // matter could disappear from Today. Neither warrants replacing this tab.
  const issue = changes.some(c => c.kind === 'Missing') ? 'missing'
    : saved.some(task => !knownFiles.has(task.matterId)) ? 'unknown-file' : undefined;
  return { changes, issue };
}

// The second read must agree with the exact list the user reviewed.
// Compare by id, so page order and equivalent time zone offsets do not matter.
export function sameTeamTasks(a: readonly Task[], b: readonly Task[]) {
  const previous = index(a);
  const current = index(b);
  return previous.size === current.size &&
    Array.from(current).every(([id, row]) => previous.get(id)?.key === row.key);
}
