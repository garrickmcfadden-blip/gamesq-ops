'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AgendaEntry } from '@/lib/agenda';
import {
  agendaSnapshot, calendarWindow, compareSnapshot, snapshotRepair, snapshotStore, storageKey,
  weekdayReview, type SavedSnapshot,
} from '@/lib/calendar-pack';

type Kind = 'weekdays' | 'snapshot' | 'missing';
const store = snapshotStore(() => window.localStorage);
const short = (day: string, year = false) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: year ? 'numeric' : undefined, timeZone: 'UTC',
});
const dates = (days: string[]) => days.map(day => short(day)).join(', ');

export function CalendarPack({ today, entries }: { today: string; entries: AgendaEntry[] }) {
  const current = useMemo(() => calendarWindow(today, entries), [today, entries]);
  const [saved, setSaved] = useState<SavedSnapshot>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const timer = useRef<number | null>(null);
  const summary = useRef<HTMLElement>(null);
  const id = useId();
  const previous = saved && typeof saved === 'object' ? saved : null;
  const diff = useMemo(() => previous && compareSnapshot(previous, today, entries), [previous, today, entries]);
  const changed = diff && (diff.status !== 'current' || diff.changedToday || diff.missing.length || diff.removed.length);
  const exceptions = previous && diff && !!changed;

  useEffect(() => {
    const read = () => setSaved(store.read());
    function sync(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) {
        read();
        setNotice('');
      }
    }
    read();
    window.addEventListener('storage', sync);
    window.addEventListener('focus', read);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('focus', read);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  function clearRecord() {
    if (!store.clear()) {
      setNotice('Could not clear the saved dates. Check site storage in your browser settings.');
      return;
    }
    setSaved(null);
    setNotice('Saved dates cleared from this browser. Calendar entries are unchanged.');
    summary.current?.focus();
  }

  function download(kind: Kind) {
    if (timer.current !== null) return;
    if (kind === 'missing') {
      // Recheck before using the delta. A second tab may have already
      // requested or cleared this window while this tab was suspended.
      const latest = store.read();
      if (!previous || JSON.stringify(previous) !== JSON.stringify(latest)) {
        setSaved(latest);
        setNotice('The saved dates changed or are unavailable. Review the window before downloading.');
        return;
      }
    }
    setBusy(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setBusy(false);
    }, 1600);
    try {
      const recurring = kind === 'weekdays';
      const repair = kind === 'missing' && previous ? snapshotRepair(previous, today, entries) : null;
      const text = repair ? repair.text : recurring ? weekdayReview() : agendaSnapshot(today, entries);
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
      const label = recurring ? 'Weekday file' : repair ? 'Missing days file' : 'Snapshot';
      if (!recurring) {
        const record = repair?.record ?? current;
        if (!store.write(record)) {
          setNotice(label + ' prepared. Dates could not be saved. Compare the file and calendar manually before importing.');
          return;
        }
        setSaved(record);
        if (repair) summary.current?.focus();
      }
      setNotice(label + ' prepared. Verify the download and import it into your calendar. If your phone only previews it, try a computer.');
    } catch {
      setNotice('Could not prepare the calendar file. Check the agenda directly and try another browser.');
    }
  }

  return (
    <>
      {exceptions && (
        <section className="calendar-exceptions" aria-label="Snapshot changes">
          <div>
            <h3>{diff.status === 'expired' ? 'Snapshot expired' : diff.status === 'ends today' ? 'Snapshot ends today'
              : diff.status === 'shifted' ? 'Snapshot no longer covers the next 14 days' : 'Snapshot dates changed'}
              <span>{short(previous.first)} – {short(previous.last, true)}</span>
            </h3>
            {diff.changedToday && <p><b>Today</b> {diff.nowListed ? 'New work appeared.' : 'No matching items remain.'} Check today directly.</p>}
            {!!diff.added.length && <p><b>Added</b> {dates(diff.added)}</p>}
            {!!diff.outside.length && <p><b>Outside the saved window</b> {dates(diff.outside)}</p>}
            {!!diff.removed.length && <p><b>No longer listed</b> {dates(diff.removed)}. Verify these reminders before removing them manually.</p>}
            <p id={id+'-changes'}>Requested dates are saved for everyone using this browser profile. Downloads and imports are unverified. Changes within a day aren’t tracked.</p>
          </div>
          {!!diff.missing.length && (
            <button type="button" disabled={busy} aria-describedby={id+'-changes'} onClick={() => download('missing')}>
              Download missing days .ics
            </button>
          )}
        </section>
      )}
      <details className="calendar-pack">
        <summary ref={summary}>Calendar reminders <span>{previous ? 'Review saved dates' : 'Use with this tab closed'}</span></summary>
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
            <h3>14-day snapshot <span>{short(current.first)} – {short(current.last)}</span></h3>
            <p id={id+'-snapshot'}>One private 8 AM review per day with open tasks, events or recorded dates across the full agenda. Internal targets, client details and item times are omitted. Check today separately. A requested one-day alert may already have passed.</p>
            <p id={id+'-storage'}>Downloading a snapshot or missing days saves only the calendar dates and window in this browser, shared by anyone using this profile. Clear them here anytime.</p>
            {!current.days.length && <p>No matching dates in this window.</p>}
          </div>
          <button type="button" disabled={busy || !current.days.length} aria-describedby={id+' '+id+'-snapshot '+id+'-storage'} onClick={() => download('snapshot')}>Download snapshot .ics</button>
        </div>
        {saved && (
          <div className="calendar-pack-option">
            <div>
              {previous ? (
                <>
                  <h3>Requested dates <span>{short(previous.first)} – {short(previous.last, true)}</span></h3>
                  <p>{dates(previous.days)}</p>
                  <p>Downloads and calendar imports cannot be confirmed. Changes within a day are not tracked. A full snapshot replaces this record. Missing days extend it without repeating previously requested dates.</p>
                </>
              ) : <p>{saved === 'invalid' ? 'The saved date record is invalid. Clear it and check your calendar.' : 'Browser storage is unavailable. Compare dates manually.'}</p>}
            </div>
            {saved !== 'unavailable' && <button type="button" onClick={clearRecord}>Clear saved dates</button>}
          </div>
        )}
      </details>
      <p className="calendar-pack-notice" role="status">{notice}</p>
    </>
  );
}
