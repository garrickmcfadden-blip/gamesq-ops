'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CalendarPack } from './calendar-pack';
import { listAgenda } from '@/lib/agenda';
import { createAgendaAlerts, type AlertState } from '@/lib/agenda-alerts';
import { useMissionControl } from '@/lib/store';

const status: Record<AlertState, string> = {
  checking: 'Checking support…',
  unsupported: 'Unavailable in this browser or device.',
  blocked: 'Blocked. Check notification permissions in this site’s browser settings.',
  off: 'Off',
  asking: 'Waiting for your permission…',
  dismissed: 'Off. Permission was not granted.',
  on: 'On for this tab',
  failed: 'Off. This device could not show the notification. Check your settings.',
};

export function AgendaAlerts({today, visible}: {today: string; visible:boolean}) {
  const {matters, milestones, tasks, events} = useMissionControl();
  const [state, setState] = useState<AlertState>('checking');
  const session = useRef<ReturnType<typeof createAgendaAlerts> | null>(null);
  const description = useId();
  const active = state === 'on';

  useEffect(() => {
    const alerts = createAgendaAlerts(window.isSecureContext ? window.Notification : undefined, setState);
    session.current = alerts;
    window.addEventListener('focus', alerts.check);
    return () => {
      window.removeEventListener('focus', alerts.check);
      alerts.dispose();
      session.current = null;
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const check = () => session.current?.tick(today, () => {
      return listAgenda(matters, milestones, tasks, events, today);
    });
    check();
    const timer = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [active, today, matters, milestones, tasks, events]);

  return <div className="reminder-tools"><details className="alert-disclosure">
    <summary>Browser reminders <span>{status[state]}</span></summary>
    <section className="agenda-alerts" aria-label="Browser reminders">
    <div>
      <span className="sr-only" role="status">{status[state]}</span>
      <p id={description}>Counts of open tasks due through today, today’s events and recorded dates. One summary now, then after 8 AM local time on days with items. Keep this tab open and signed in. Delivery depends on your browser and device. Verify your calendar separately.</p>
    </div>
    <button type="button" aria-describedby={description}
      disabled={['checking', 'asking', 'unsupported', 'blocked'].includes(state)}
      onClick={() => active ? session.current?.disable() : void session.current?.enable()}>
      {active ? 'Turn off reminders' : 'Enable reminders'}
    </button>
  </section></details>
    {visible && <CalendarPack today={today} entries={listAgenda(matters,milestones,tasks,events,today)}/>}
  </div>;
}
