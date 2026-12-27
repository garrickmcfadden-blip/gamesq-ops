import type { Task } from './types';
import type { SaveStatus } from '@/components/save-status';

// A verified stale snapshot is different from a write with a missing receipt.
export class StaleTask extends Error {
  constructor(readonly current: Task) { super('Task changed. Review the saved task before acting.'); }
}
export const taskColumns = 'id,matter_id,title,owner,due_at,priority,status';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const statuses = ['open', 'in_progress', 'waiting', 'done'];
const priorities = ['critical', 'high', 'medium', 'low'];
export function dueKey(value: string): string {
  if (value === 'No due date') return 'none';
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(value);
  if (!match) throw new Error('Task date could not be verified.');
  const calendar = Date.parse(`${match[1]}T00:00:00Z`);
  const clock = match[2].split(':').map(Number);
  if (!Number.isFinite(calendar) || new Date(calendar).toISOString().slice(0, 10) !== match[1] || clock[0] > 23 || clock[1] > 59 || clock[2] > 59) throw new Error('Task date could not be verified.');
  const offset = match[4] ? match[4].replace(/^([+-]\d{2})$/, '$1:00') : 'Z';
  const seconds = Date.parse(`${match[1]}T${match[2]}${offset}`);
  if (!Number.isFinite(seconds)) throw new Error('Task date could not be verified.');
  return (BigInt(seconds) * BigInt(1000) + BigInt((match[3] || '').padEnd(6, '0'))).toString();
}

const taskDueInputMessage = 'Task date/time is invalid or does not exist in your local time zone. No save was sent.';
class TaskDueInputError extends Error {
  constructor() { super(taskDueInputMessage); this.name = 'TaskDueInputError'; }
}

// Only new, unzoned task input is browser-local. Reads, status updates and
// recovery must keep the existing stored instant, including old journal hashes.
export function taskCreationDue(value: string): string {
  try {
    if (typeof value !== 'string') throw new Error('Invalid task date');
    if (value === 'No due date') return value;
    const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(value);
    if (!match) throw new Error('Invalid task date');
    dueKey(value);
    if (match[4]) return value;
    const calendar = match[1].split('-').map(Number);
    const clock = match[2].split(':').map(Number);
    const fraction = match[3] || '';
    const milliseconds = fraction.padEnd(3, '0').slice(0, 3);
    const local = new Date(`${match[1]}T${match[2]}.${milliseconds}`);
    if (!Number.isFinite(local.getTime()) || local.getFullYear() !== calendar[0] || local.getMonth() + 1 !== calendar[1] || local.getDate() !== calendar[2] || local.getHours() !== clock[0] || local.getMinutes() !== clock[1] || local.getSeconds() !== clock[2]) throw new Error('Invalid local task date');
    const iso = local.toISOString();
    const normalized = fraction.length > 3 ? iso.replace(/Z$/, `${fraction.slice(3)}Z`) : iso;
    dueKey(normalized);
    return normalized;
  } catch { throw new TaskDueInputError(); }
}

export function taskKey(task: Task): string {
  if (typeof task.id !== 'string' || typeof task.matterId !== 'string' || typeof task.due !== 'string' || !uuid.test(task.id) || !uuid.test(task.matterId) || typeof task.title !== 'string' || !task.title.trim() || typeof task.owner !== 'string' || !priorities.includes(task.priority) || !statuses.includes(task.status)) throw new Error('Task identity or fields could not be verified.');
  return JSON.stringify(['task-v1', task.id, task.matterId, task.title, task.owner, dueKey(task.due), task.priority, task.status]);
}

// A date the browser cannot interpret still counts as a recorded date. Only
// SQL NULL (mapped to this sentinel on read) can be filled by the planner.
export function taskPlanNeeds(task: Task) {
  return {
    owner: !/^(garrick|doug)$/i.test(task.owner?.trim()),
    due: task.due === 'No due date',
  };
}

// Check the preview again at the write boundary. In particular, an owner-only
// change must leave every digit of an existing timestamptz untouched.
export function taskPlanPatch(before: Task, after: Task) {
  taskKey(before);
  const needs = taskPlanNeeds(before);
  if (before.status === 'done' || !(needs.owner || needs.due) ||
      taskKey(after) !== taskKey({ ...before, owner: after.owner, due: after.due }) ||
      (needs.owner ? !['Garrick', 'Doug'].includes(after.owner) : before.owner !== after.owner) ||
      (needs.due ? !/T\d\d:\d\d:00\.000Z$/.test(after.due) : before.due !== after.due) ||
      !/(?:Z|[+-]\d\d(?::?\d\d)?)$/.test(after.due)) {
    throw new Error('Check the task, owner and due date. No changes were sent.');
  }
  return { ...(needs.owner ? { owner: after.owner } : {}), ...(needs.due ? { due_at: after.due } : {}) };
}

export function previewTaskPlan(before: Task, owner: string, day: string, time: string): Task {
  const needs = taskPlanNeeds(before);
  const after = { ...before };
  if (needs.owner) after.owner = owner;
  if (needs.due) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) throw new TaskDueInputError();
    after.due = taskCreationDue(day + 'T' + time + ':00');
    // During a fall-back hour the same wall clock time can mean two instants.
    const local = new Date(after.due);
    const delta = new Date(local.getTime() + 86_400_000).getTimezoneOffset() - local.getTimezoneOffset();
    const later = new Date(local.getTime() + delta * 60_000);
    if (delta > 0 && later.toDateString() === local.toDateString() &&
        later.getHours() === local.getHours() && later.getMinutes() === local.getMinutes()) {
      throw new Error('That time occurs twice in your time zone. Choose a different time.');
    }
  }
  taskPlanPatch(before, after);
  return after;
}

export function verifiedTaskRows(data: unknown, id: string, expected?: Task): Task {
  if (!Array.isArray(data) || data.length !== 1 || !data[0] || typeof data[0] !== 'object') throw new Error('Task save returned no unique record. Read again.');
  const row = data[0] as Record<string, unknown>;
  if (row.due_at !== null && typeof row.due_at !== 'string') throw new Error('Task date was missing.');
  const task = { id: row.id, matterId: row.matter_id, title: row.title, owner: row.owner, due: row.due_at === null ? 'No due date' : row.due_at, priority: row.priority, status: row.status } as Task;
  taskKey(task);
  if (task.id !== id || (expected && taskKey(task) !== taskKey(expected))) throw new Error('Task record did not match the intended save. Read again.');
  return task;
}

type Marker = { version: 1; kind: 'create' | 'status' | 'plan'; id: string; hash: string; source: 'matter' | 'queue' | 'brief'; status: Task['status'] };
export type TaskSaveView = { ready: boolean; busy: boolean; creation: 'idle' | 'saving' | 'unverified'; updates: Record<string, 'saving' | 'unverified'>; recovery: Marker[]; error: string };
export const initialTaskSaveView: TaskSaveView = { ready: false, busy: false, creation: 'idle', updates: {}, recovery: [], error: '' };
type Dependencies = {
  identity: (attorneyOnly?: boolean) => Promise<string>; storage: () => Storage;
  create: (task: Task) => Promise<Task>; update: (before: Task, status: Task['status']) => Promise<Task>; read: (id: string) => Promise<Task>;
  plan: (before: Task, after: Task, begin: () => Promise<void>) => Promise<Task>;
  onTask: (task: Task) => void; onView: (view: TaskSaveView) => void; onStatus: (status: SaveStatus) => void;
};

// One provider/tab coordinates its task operations. RLS remains authoritative.
// The journal holds IDs/status/hash only, never draft text or session credentials.
export class TaskSaves {
  private active = true;
  private ready = false;
  private busy = false;
  private key = '';
  private records: Marker[] = [];
  private error = '';
  constructor(private readonly deps: Dependencies) {}
  stop() { this.active = false; }
  blocked(id?: string) { return !this.active || !this.ready || this.busy || this.records.length >= 32 || (id ? this.records.some(row => row.id === id) : this.records.some(row => row.kind === 'create')); }
  private emit() {
    if (!this.active) return;
    this.deps.onView({ ready: this.ready, busy: this.busy, creation: this.records.some(row => row.kind === 'create') ? (this.busy ? 'saving' : 'unverified') : 'idle', updates: Object.fromEntries(this.records.filter(row => row.kind !== 'create').map(row => [row.id, this.busy ? 'saving' : 'unverified'])), recovery: this.records.map(row => ({ ...row })), error: this.error });
  }
  private parse(raw: string | null): Marker[] {
    if (raw === null) return [];
    const values: unknown = JSON.parse(raw);
    if (!Array.isArray(values) || values.length > 32) throw new Error('Task recovery metadata is invalid.');
    const ids = new Set<string>();
    for (const value of values) {
      if (!value || typeof value !== 'object' || Object.keys(value).sort().join(',') !== 'hash,id,kind,source,status,version') throw new Error('Task recovery metadata is invalid.');
      const row = value as Marker;
      if (row.version !== 1 || !['create', 'status', 'plan'].includes(row.kind) || !uuid.test(row.id) || !/^[0-9a-f]{64}$/.test(row.hash) || !['matter', 'queue', 'brief'].includes(row.source) || !statuses.includes(row.status) || ids.has(row.id)) throw new Error('Task recovery metadata is invalid.');
      ids.add(row.id);
    }
    if (values.filter(row => (row as Marker).kind === 'create').length > 1) throw new Error('Task recovery metadata is invalid.');
    return values as Marker[];
  }
  private async identity(attorneyOnly = false) {
    const key = this.key;
    const current = this.active && key ? await this.deps.identity(attorneyOnly) : '';
    // A provider may stop while its asynchronous namespace lookup is pending.
    if (!this.active || !key || this.key !== key || current !== key) { this.ready = false; throw new Error('Task account changed. Sign in again before saving tasks.'); }
  }
  async initialize() {
    if (this.busy || !this.active) return;
    this.busy = true;
    try {
      this.key = await this.deps.identity();
      if (!this.active || !this.key) throw new Error('Task account could not be checked.');
      this.records = this.parse(this.deps.storage().getItem(this.key));
      this.ready = true; this.error = '';
    } catch { this.ready = false; this.error = 'Task saves are blocked because account or recovery storage could not be checked.'; }
    finally { this.busy = false; this.emit(); }
  }
  private persist(records: Marker[]) {
    const storage = this.deps.storage();
    if (records.length) { const value = JSON.stringify(records); storage.setItem(this.key, value); if (storage.getItem(this.key) !== value) throw new Error('Task recovery metadata was not retained.'); }
    else { storage.removeItem(this.key); if (storage.getItem(this.key) !== null) throw new Error('Task recovery metadata was not cleared.'); }
    this.records = records;
  }
  private async hash(task: Task) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(taskKey(task)));
    return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
  }
  private async finish(marker: Marker, task: Task) {
    if (task.id !== marker.id || task.status !== marker.status || await this.hash(task) !== marker.hash) throw new Error('Task changed or could not be confirmed.');
    await this.identity(marker.kind === 'plan');
    this.persist(this.records.filter(row => row.id !== marker.id));
    this.deps.onTask(task);
    this.deps.onStatus({ type: 'success', message: 'Task save verified.' });
  }
  private async run(task: Task, kind: Marker['kind'], source: Marker['source'], send: (begin: () => Promise<void>) => Promise<Task>) {
    if (this.blocked(kind === 'create' ? undefined : task.id)) return false;
    this.busy = true; this.emit(); let submitted = false, checkingPlan = false;
    try {
      await this.identity(kind === 'plan');
      const marker: Marker = { version: 1, kind, id: task.id, hash: await this.hash(task), source, status: task.status };
      // The planner reads the latest task and file before journaling. A failed
      // preflight cannot leave an impossible-to-confirm write in recovery.
      const begin = async () => {
        checkingPlan = false;
        await this.identity(kind === 'plan');
        this.persist([...this.records, marker]); this.emit();
        await this.identity(kind === 'plan'); submitted = true;
        this.deps.onStatus({ type: 'saving', message: 'Verifying task save…' });
      };
      if (kind === 'plan') checkingPlan = true;
      else await begin();
      const saved = await send(begin);
      if (!submitted) throw new Error('Task write did not begin.');
      await this.finish(marker, saved); this.error = ''; return true;
    } catch (error) {
      if ((submitted || checkingPlan) && kind !== 'create' && error instanceof StaleTask && error.current.id===task.id && error.current.matterId===task.matterId) {
        try {
          await this.identity(kind === 'plan');
          if (submitted) this.persist(this.records.filter(r=>r.id!==task.id));
          this.deps.onTask(error.current);
          this.error=kind === 'plan' ? 'The task changed on another screen. No owner or date change was made. Review the updated task.'
            : 'The task changed on another screen. No status change was made. Review the updated task.';
          this.deps.onStatus({type:'error',message:this.error});
          return false;
        } catch { /* Keep the journal if the new state cannot be verified. */ }
      }
      this.error = checkingPlan ? 'Could not verify the open file and task. No changes were sent. Check the file before trying again.'
        : submitted ? 'Task save is unconfirmed. Read the same task again before another attempt. No automatic retry was sent.' : 'Task save was not started. Recovery storage or account checks failed.';
      if (!submitted && !checkingPlan) this.ready = false;
      if (this.active) this.deps.onStatus({ type: 'error', message: this.error });
      return false;
    } finally { this.busy = false; this.emit(); }
  }
  async create(input: Omit<Task, 'id'>, source: Marker['source']): Promise<Task|false> {
    if (this.blocked()) return false;
    if (!['matter', 'queue', 'brief'].includes(source)) return false;
    try {
      const due = taskCreationDue(input.due);
      if (this.error === taskDueInputMessage) this.error = '';
      const task = { ...input, due, id: crypto.randomUUID() };
      // Only return the generated ID after finish() checks this exact row and account.
      // Separate tasks can share a matter, title, owner and due time.
      return this.run(task, 'create', source, () => this.deps.create(task))
        .then<Task|false>(verified => verified ? task : false);
    } catch (error) {
      if (error instanceof TaskDueInputError) this.error = taskDueInputMessage;
      else { this.ready = false; this.error = 'A task identifier could not be created. No save was sent.'; }
      this.deps.onStatus({ type: 'error', message: this.error }); this.emit(); return false;
    }
  }
  async update(before: Task, status: Task['status']) {
    const after = { ...before, status };
    return this.run(after, 'status', 'matter', () => this.deps.update(before, status));
  }
  async plan(before: Task, after: Task) {
    try { taskPlanPatch(before, after); } catch { return false; }
    return this.run(after, 'plan', 'matter', begin => this.deps.plan(before, after, begin));
  }
  async recover(id: string) {
    if (!this.ready || this.busy || !this.active) return false;
    const marker = this.records.find(row => row.id === id); if (!marker) return false;
    this.busy = true; this.emit();
    try {
      await this.identity(marker.kind === 'plan'); const row = await this.deps.read(id); await this.finish(marker, row); this.error = ''; return true;
    } catch { this.error = 'Task recovery is still unconfirmed. No INSERT, UPDATE or DELETE was sent.'; if (this.active) this.deps.onStatus({ type: 'error', message: this.error }); return false; }
    finally { this.busy = false; this.emit(); }
  }
}
