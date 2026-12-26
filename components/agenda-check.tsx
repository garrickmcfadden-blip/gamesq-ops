'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgendaEntry } from '@/lib/agenda';
import { compareAgenda } from '@/lib/agenda-compare';
import { readTeamAgenda } from '@/lib/agenda-read';

type Check = { at: Date; loaded: AgendaEntry[]; differences: ReturnType<typeof compareAgenda> };
const interval = 5 * 60 * 1000;
const clock = (date: Date) => date.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
function description(entry?: AgendaEntry) {
  if (!entry) return 'No matching entry';
  const date = new Date(entry.day+'T12:00:00Z').toLocaleDateString('en-US',
    {timeZone:'UTC', month:'short',day:'numeric',year:'numeric'});
  return [date,entry.time && clock(new Date(entry.time)),entry.client,entry.label,entry.owner,
    entry.kind === 'Target' && 'Internal target'].filter(Boolean).join(' · ');
}

// A read-only comparison protects drafts. Never replace the workspace beneath an editor.
export function AgendaCheck({today, entries}:{today:string; entries:AgendaEntry[]}) {
  const [result,setResult] = useState<Check>();
  const [watch,setWatch] = useState(false);
  const [failed,setFailed] = useState(false);
  const [busy,setBusy] = useState(false);
  const [limit,setLimit] = useState(4);
  const generation = useRef(0);
  const inFlight = useRef(false);
  const last = useRef(0);
  const run = useCallback(async () => {
    if (inFlight.current) return;
    const version = ++generation.current;
    inFlight.current = true;
    last.current = Date.now();
    setBusy(true);
    let timer: number | undefined;
    try {
      const fresh = await Promise.race([
        readTeamAgenda(today),
        new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('Timeout')), 20000); }),
      ]);
      if (version !== generation.current) return;
      const differences = compareAgenda(entries, fresh);
      setResult({loaded:entries, differences, at:new Date()});
      setLimit(4);
      setFailed(false);
    } catch {
      if (version === generation.current) setFailed(true);
    } finally {
      window.clearTimeout(timer);
      if (version === generation.current) { inFlight.current=false; setBusy(false); }
    }
  },[today, entries]);

  const invalidate = useCallback(() => { generation.current += 1; }, []);
  useEffect(() => {
    // Cancel the result if the view, loaded data or local calendar day changes mid-check.
    inFlight.current = false;
    setBusy(false);
    return invalidate;
  },[run,invalidate]);

  useEffect(() => {
    if (!watch) return;
    const tick = () => {
      if (document.visibilityState === 'visible' && Date.now()-last.current >= interval) void run();
    };
    const timer = window.setInterval(tick,15000);
    document.addEventListener('visibilitychange',tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',tick);
    };
  },[watch,run]);

  const outdated = result && result.loaded !== entries;
  const changes = result?.differences || [];
  if (!busy && !failed && !result && !watch) {
    return <div className="agenda-quick-check">
      <button type="button" onClick={()=>void run()}>Check team dates</button>
      <span>Compare with saved entries</span>
    </div>;
  }
  return <section className="agenda-check" aria-label="Team date check" data-warning={!!(failed || outdated || changes.length)}>
    <div className="agenda-check-line">
      <div role="status">
        <strong>{failed ? 'Could not verify team dates' : outdated ? 'This view changed since the last check' :
          !result ? 'Team dates' : changes.length ? changes.length+' '+(changes.length === 1 ? 'difference' : 'differences')+' at '+clock(result.at)
          : 'Agenda matched team data at '+clock(result.at)}</strong>
        <p>{busy ? 'Comparing this tab with saved team entries…' :
          failed ? 'Retry before relying on this view. Any earlier results below may be stale.' :
          outdated ? 'Check again before using earlier results.' :
          changes.length ? 'Save any drafts and reload before acting or exporting. Your calendar is separate.' :
          'Check saved Mission Control dates across devices, including time changes.'}</p>
      </div>
      <button type="button" onClick={()=>void run()} disabled={busy}>Check team dates</button>
    </div>
    {!!changes.length && <div className="agenda-differences">
      {changes.slice(0,limit).map(change=><div key={change.key}>
        <strong>{change.kind==='updated'?'Changed':change.kind==='added'?'New on team agenda':'No longer on team agenda'}</strong>
        {change.before && <p>This tab · {description(change.before)}</p>}
        {change.after && <p>Team · {description(change.after)}</p>}
      </div>)}
      {changes.length>limit && <button type="button" onClick={()=>setLimit(n=>n+10)}>Show more changes</button>}
    </div>}
    <label><input type="checkbox" checked={watch} onChange={event=>{
      setWatch(event.target.checked);
      if(event.target.checked) void run();
    }}/> Check every 5 minutes while this agenda is visible</label>
  </section>;
}
