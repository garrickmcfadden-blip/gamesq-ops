import type { AgendaEntry } from './agenda';
import { localDay } from './calendar-day';

export type AlertState = 'checking' | 'unsupported' | 'blocked' | 'off' | 'asking' | 'dismissed' | 'on' | 'failed';
type Item = Pick<AgendaEntry, 'day' | 'kind'>;

// Only fixed strings and counts may reach the OS (including the lock screen).
export function summaryText(items: readonly Item[], today: string) {
  let tasks = 0, events = 0, recorded = 0;
  for (const { day, kind } of items) {
    if (localDay(day) !== day) continue;
    if (kind === 'Task' && day <= today) tasks++;
    if (kind === 'Event' && day === today) events++;
    if (kind === 'Recorded' && day === today) recorded++;
  }
  if (!tasks && !events && !recorded) return '';
  return [
    tasks + (tasks === 1 ? ' open task' : ' open tasks') + ' due through today',
    events + (events === 1 ? ' event' : ' events') + ' today',
    recorded + (recorded === 1 ? ' recorded date' : ' recorded dates') + ' today',
  ].join(' · ') + '. Verify your calendar.';
}

// One instance per signed-in mount. Browser permission can outlive the tab,
// but a previously granted permission never enables a new instance.
export function createAgendaAlerts(api: typeof Notification | undefined, changed: (state: AlertState) => void) {
  let state: AlertState = 'checking';
  let disposed = false;
  let lastDay = '';
  let current: Notification | undefined;

  function close() {
    if (!current) return;
    current.onerror = null;
    current.close();
    current = undefined;
  }

  function set(next: AlertState) {
    if (disposed || state === next) return;
    if (next !== 'on') {
      close();
      lastDay = '';
    }
    state = next;
    changed(next);
  }

  function check() {
    if (disposed || state === 'asking') return;
    if (!api || typeof api.requestPermission !== 'function') return set('unsupported');
    if (api.permission === 'denied') return set('blocked');
    if (state === 'checking' || state === 'blocked' || (state === 'on' && api.permission !== 'granted')) set('off');
  }

  // Only the explicit button click calls this function. A grant arriving after
  // sign-out or unmount cannot reactivate a previous session.
  async function enable() {
    check();
    if (disposed || !api || !['off', 'dismissed', 'failed'].includes(state)) return;
    set('asking');
    try {
      const permission = api.permission === 'granted' ? 'granted' : await api.requestPermission();
      set(permission === 'granted' ? 'on' : permission === 'denied' ? 'blocked' : 'dismissed');
    } catch {
      set('failed');
    }
  }

  // Call the agenda builder lazily. Ignore stale days while a sleeping tab
  // catches up, and never send a backlog of missed reminders.
  function tick(today: string, read: () => readonly Item[], now = new Date()) {
    check();
    if (disposed || !api || state !== 'on' || localDay(now) !== today) return;
    if (lastDay && (today <= lastDay || now.getHours() < 8)) return;
    const first = !lastDay;
    const body = summaryText(read(), today);
    if (!first && !body) return;
    lastDay = today;
    close();
    try {
      current = new api('Mission Control', {
        body: body || 'Reminders are on for this tab. No matching items in the loaded agenda. Verify your calendar.',
      });
      current.onerror = () => set('failed');
    } catch {
      // Some devices expose Notification but do not support its constructor.
      set('failed');
    }
  }

  check();
  return {
    check, enable, tick,
    disable() { if (state === 'on') set('off'); },
    dispose() { disposed = true; close(); },
  };
}
