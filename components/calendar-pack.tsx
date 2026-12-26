'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AgendaEntry } from '@/lib/agenda';
import { agendaSnapshot, calendarWindow, weekdayReview } from '@/lib/calendar-pack';

type Kind = 'weekdays' | 'snapshot';
const short = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
});

export function CalendarPack({ today, entries }: { today: string; entries: AgendaEntry[] }) {
  const { first, last, days } = useMemo(() => calendarWindow(today, entries), [today, entries]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const timer = useRef<number | null>(null);
  const id = useId();

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  function download(kind: Kind) {
    if (timer.current !== null) return;
    setBusy(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setBusy(false);
    }, 1600);
    try {
      const recurring = kind === 'weekdays';
      const text = recurring ? weekdayReview() : agendaSnapshot(today, entries);
      const url = URL.createObjectURL(new Blob([text], {type: 'text/calendar;charset=utf-8'}));
      // Give mobile browsers time to hand the local file to a preview app.
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Mission-Control-' + kind + '.ics';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); }
      setNotice((recurring ? 'Weekday file' : 'Snapshot') + ' prepared. Open the file in your calendar. If your phone only previews it, try importing on a computer.');
    } catch {
      setNotice('Could not prepare the calendar file. Check the agenda directly and try another browser.');
    }
  }

  return (
    <details className="calendar-pack">
      <summary>Calendar reminders <span>Use with this tab closed</span></summary>
      <p id={id}>Import a file into your calendar and verify its alerts. Nothing imports or syncs automatically. Delivery depends on your calendar settings. Importing twice can create duplicates.</p>
      <div className="calendar-pack-option">
        <div>
          <h3>Weekdays at 8 AM</h3>
          <p id={id+'-weekdays'}>Repeat every Monday through Friday in local time. The reminder links to Mission Control.</p>
        </div>
        <button type="button" disabled={busy} aria-describedby={id+' '+id+'-weekdays'} onClick={() => download('weekdays')}>Download weekdays .ics</button>
      </div>
      <div className="calendar-pack-option">
        <div>
          <h3>14-day snapshot <span>{short(first)} – {short(last)}</span></h3>
          <p id={id+'-snapshot'}>One private 8 AM review per day with open tasks, events or recorded dates across the full agenda. Internal targets, client details and item times are omitted. Check today separately. A requested one-day alert may already have passed.</p>
          {!days.length && <p>No matching dates in this window.</p>}
        </div>
        <button type="button" disabled={busy || !days.length} aria-describedby={id+' '+id+'-snapshot'} onClick={() => download('snapshot')}>Download snapshot .ics</button>
      </div>
      <p role="status">{notice}</p>
    </details>
  );
}
