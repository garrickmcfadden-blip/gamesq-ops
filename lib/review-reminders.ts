import { dayGap, localDay } from './calendar-day';
import type { Task } from './types';

export const reviewNotice = {
  title: 'Mission Control',
  body: 'A review is due tomorrow. Open the agenda to check the time.',
} as const;

// Timed tasks are instants. The reminder uses the same local clock time on
// the preceding calendar day, which can be 23 or 25 hours earlier.
export function reviewTime(due: string) {
  if (typeof due !== 'string' || due.length <= 10 || !localDay(due)) return;
  const date = new Date(due.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
  const prior = new Date(date);
  prior.setDate(prior.getDate() - 1);
  const first = localDay(prior);
  const last = localDay(date);
  // Reject a skipped clock time. On a repeated hour setDate picks the first occurrence.
  if (!first || !last || dayGap(first, last) !== 1 ||
      prior.getHours() !== date.getHours() || prior.getMinutes() !== date.getMinutes()) return;
  return { at: prior.getTime(), due: date.getTime() };
}

export type ReminderPhase = 'asking' | 'armed' | 'offline' | 'waiting' | 'checking' | 'pending' |
  'delivered' | 'unverified' | 'failed' | 'blocked' | 'dismissed' | 'unsupported' | 'expired' | 'changed';
export type ReviewReceipt = {
  id: string;
  state: ReminderPhase;
  at: number;
  shown?: number;
};
type Watch = ReviewReceipt & { target: Task; due: number; notice?: Notification; issued?: number; readToken?: symbol };
type Dependencies = {
  api: typeof Notification | undefined;
  read: (id: string) => Promise<Task>;
  changed: (items: ReviewReceipt[]) => void;
  now?: () => number;
  online?: () => boolean;
};
export function watching(state: ReminderPhase) {
  return ['asking', 'armed', 'offline', 'waiting', 'checking', 'pending'].includes(state);
}

function sameReview(target: Task, current?: Task): current is Task {
  return !!current && current.id === target.id && current.matterId === target.matterId &&
    current.owner === target.owner && current.title === target.title &&
    ['open', 'in_progress', 'waiting'].includes(current.status);
}

// Lives only for the current signed-in tab. A Watch object is also a generation
// token: replacement invalidates any permission request, read or display callback.
export function createReviewReminders({ api, read, changed, now = () => Date.now(), online = () => true }: Dependencies) {
  let disposed = false;
  let current = new Map<string, Task>();
  let busy: ReadonlySet<string> = new Set();
  const watches = new Map<string, Watch>();
  const issued = new Set<string>();
  const live = (watch: Watch) => !disposed && watches.get(watch.id) === watch;
  const key = (watch: Watch) => watch.id + '/' + watch.due;
  const expired = (watch: Watch) => now() >= watch.at + 60_000 || now() >= watch.due;

  function emit() {
    if (!disposed) changed([...watches.values()].map(({ id, state, at, shown }) => ({ id, state, at, shown })));
  }

  function release(watch: Watch) {
    if (!watch.notice) return;
    watch.notice.onshow = null;
    watch.notice.onerror = null;
    try { watch.notice.close(); } catch { /* Some browsers do not support close. */ }
    watch.notice = undefined;
  }

  function set(watch: Watch, state: ReminderPhase) {
    if (!live(watch) || watch.state === state) return;
    if (state !== 'delivered' && !watching(state)) release(watch);
    watch.state = state;
    emit();
  }

  function permitted(watch: Watch) {
    try {
      if (api?.permission === 'granted') return true;
      set(watch, api?.permission === 'denied' ? 'blocked' : 'dismissed');
    } catch { set(watch, 'unsupported'); }
    return false;
  }

  async function enable(task: Task) {
    const previous = watches.get(task.id);
    const timing = reviewTime(task.due);
    if (disposed || !task.id || !task.matterId || !timing || task.status === 'done' ||
      (previous && watching(previous.state))) return;
    const watch: Watch = { id: task.id, target: { ...task }, ...timing, state: 'asking' };
    if (issued.has(key(watch))) return;
    if (previous) release(previous);
    watches.set(task.id, watch);
    emit();
    const active = current.get(task.id);
    if (!sameReview(task, active) || reviewTime(active.due)?.due !== watch.due) return set(watch, 'changed');
    if (watch.at <= now()) return set(watch, 'expired');
    try {
      if (!api || typeof api.requestPermission !== 'function') return set(watch, 'unsupported');
      if (api.permission === 'denied') return set(watch, 'blocked');
      const permission = api.permission === 'granted' ? 'granted' : await api.requestPermission();
      if (!live(watch) || watch.state !== 'asking') return;
      if (permission !== 'granted') return set(watch, permission === 'denied' ? 'blocked' : 'dismissed');
      if (watch.at <= now()) return set(watch, 'expired');
      if (permitted(watch)) set(watch, !online() ? 'offline' : busy.has(task.id) ? 'waiting' : 'armed');
    } catch {
      if (watch.state === 'asking') set(watch, 'failed');
    }
  }

  async function check(watch: Watch) {
    if (!live(watch) || !watching(watch.state) || watch.state === 'asking') return;
    if (watch.state === 'pending') {
      if (now() - watch.issued! >= 15_000) set(watch, 'unverified');
      return;
    }
    if (!permitted(watch)) return;
    if (expired(watch)) return set(watch, 'expired');
    if (!online()) return set(watch, 'offline');
    if (busy.has(watch.id)) return set(watch, 'waiting');
    if (now() < watch.at) return set(watch, 'armed');
    if (watch.state === 'checking') return;

    // A local save or reconnect can invalidate a read, even if the visible
    // task looks the same when that earlier promise eventually resolves.
    const readToken = Symbol();
    watch.readToken = readToken;
    set(watch, 'checking');
    const currentRead = () => live(watch) && watch.state === 'checking' && watch.readToken === readToken;
    let saved: Task;
    try { saved = await read(watch.id); }
    catch { if (currentRead()) set(watch, 'unverified'); return; }
    if (!currentRead() || !permitted(watch)) return;
    if (!sameReview(watch.target, saved) || reviewTime(saved.due)?.due !== watch.due ||
        reviewTime(saved.due)?.at !== watch.at) return set(watch, 'changed');
    if (expired(watch)) return set(watch, 'expired');
    if (busy.has(watch.id) || !online() || now() < watch.at) return set(watch, 'unverified');
    if (!api || issued.has(key(watch))) return set(watch, 'unverified');

    // Reserve this occurrence before calling the OS. Never retry an uncertain display.
    issued.add(key(watch));
    watch.issued = now();
    set(watch, 'pending');
    try {
      const notice = new api(reviewNotice.title, { body: reviewNotice.body });
      watch.notice = notice;
      notice.onshow = () => {
        if (!live(watch) || watch.state !== 'pending') return;
        watch.shown = now();
        set(watch, 'delivered');
      };
      notice.onerror = () => { if (watch.state === 'pending') set(watch, 'failed'); };
    } catch { set(watch, 'failed'); }
  }

  async function tick() {
    if (!disposed) await Promise.all([...watches.values()].map(check));
  }

  function sync(tasks: readonly Task[], inFlight: ReadonlySet<string> = new Set()) {
    if (disposed) return;
    current = new Map(tasks.map(task => [task.id, task]));
    busy = inFlight;
    for (const watch of watches.values()) {
      if (!watching(watch.state) && !watch.notice) continue;
      const task = current.get(watch.id);
      const timing = task && reviewTime(task.due);
      // Preserve the receipt in the tab, but dismiss an alert for a task
      // that is no longer active at that time.
      if (watch.state === 'delivered') {
        if (!sameReview(watch.target, task) || timing?.due !== watch.due) release(watch);
        continue;
      }
      if (!sameReview(watch.target, task) || !timing) {
        set(watch, 'changed');
      } else if (watch.due !== timing.due || watch.at !== timing.at) {
        if (watch.state === 'asking' || watch.state === 'pending') {
          set(watch, 'changed');
          continue;
        }
        const next: Watch = { id: task.id, target: { ...task }, ...timing, state: 'armed' };
        if (next.at <= now() || issued.has(key(next))) next.state = 'expired';
        watches.set(task.id, next);
        emit();
      }
    }
    void tick();
  }

  return {
    enable, sync, tick,
    disable(id: string) {
      const watch = watches.get(id);
      if (!watch || disposed || watch.state === 'delivered') return;
      watches.delete(id);
      release(watch);
      emit();
    },
    dispose() {
      disposed = true;
      for (const watch of watches.values()) release(watch);
      watches.clear();
      current.clear();
      issued.clear();
    },
  };
}
