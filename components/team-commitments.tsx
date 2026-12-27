'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchTasks } from '@/lib/db';
import { useMissionControl } from '@/lib/store';
import { compareTeamTasks, sameTeamTasks, type TeamTaskChange, type TeamTaskReview } from '@/lib/team-commitments';
import type { Task } from '@/lib/types';

const interval = 60_000;
const returnDelay = 5_000;
const timeout = 20_000;
const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const dueDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const labels = { open: 'Open', in_progress: 'In progress', waiting: 'Waiting', done: 'Done' };
type Check = TeamTaskReview & {
  at: Date;
  loaded: Task[];
  saved: Task[];
  outcome?: 'applied' | 'changed-again';
};

function due(value: string) {
  if (value === 'No due date') return value;
  const iso = value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
  // Show the exact stored timestamp if rounding would obscure a difference.
  if (!/:00(?:\.0+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(iso)) return value;
  return dueDate.format(new Date(iso));
}

function describe(task: Task, names: Map<string, string>) {
  return [names.get(task.matterId) || 'File unavailable', task.title, task.owner.trim() || 'Unassigned',
    due(task.due), labels[task.status], task.priority + ' priority'].join(' · ');
}

function Difference({ change, names }: { change: TeamTaskChange; names: Map<string, string> }) {
  const { before, after } = change;
  if (before && after && before.status !== after.status && sameTeamTasks([{ ...before, status: after.status }], [after])) {
    return <div>
      <p><b>{names.get(after.matterId) || 'File unavailable'}</b> {after.title}</p>
      <p>{after.owner.trim() || 'Unassigned'} · {due(after.due)}</p>
      <p><b>This tab</b> {labels[before.status]} · <b>Team</b> {labels[after.status]}</p>
    </div>;
  }
  return <div>
    {before && <p><b>This tab</b> {describe(before, names)}</p>}
    {after && <p><b>Team</b> {describe(after, names)}</p>}
  </div>;
}

export function TeamCommitments() {
  const { tasks, matters, hydrated, saveStatus, taskSaves, reviewMoves, touchState, applyTeamTasks,
    pendingWrites, refreshIssue } = useMissionControl();
  const paused = !hydrated || pendingWrites || refreshIssue || saveStatus.type === 'saving' || touchState === 'saving' ||
    !taskSaves.ready || taskSaves.busy || taskSaves.recovery.length > 0 || reviewMoves.busy || !!reviewMoves.notice;
  const names = useMemo(() => new Map(matters.map(m => [m.id, m.client || m.title])), [matters]);
  const [check, setCheck] = useState<Check>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(2);
  const request = useRef<{ timer: number }>();
  const lastRead = useRef(-Infinity);

  const cancel = useCallback(() => {
    window.clearTimeout(request.current?.timer);
    request.current = undefined;
  }, []);

  // Old results must not take effect after a local write, a file change,
  // a tab switch or an unmount. The store also guards the final assignment.
  useEffect(() => {
    setBusy(false);
    return cancel;
  }, [tasks, names, paused, cancel]);

  const run = useCallback(async (reviewed?: Check) => {
    if (paused || request.current || document.visibilityState !== 'visible') return;
    if (reviewed && (reviewed.loaded !== tasks || reviewed.issue || !reviewed.changes.length)) return;
    const ticket = { timer: 0 };
    request.current = ticket;
    lastRead.current = performance.now();
    setBusy(true);
    ticket.timer = window.setTimeout(() => {
      if (request.current !== ticket) return;
      cancel();
      setFailed(true);
      setBusy(false);
    }, timeout);
    try {
      const saved = await fetchTasks();
      if (request.current !== ticket || document.visibilityState !== 'visible') return;
      const at = new Date();
      const review = compareTeamTasks(tasks, saved, new Set(names.keys()));
      if (reviewed && !review.issue && review.changes.length && sameTeamTasks(reviewed.saved, saved)) {
        if (!applyTeamTasks(tasks, saved)) throw new Error('Local tasks changed during the check.');
        setCheck({ at, loaded: saved, saved, changes: [], outcome: 'applied' });
      } else {
        setCheck({ at, loaded: tasks, saved, ...review, outcome: reviewed ? 'changed-again' : undefined });
      }
      setFailed(false);
      setLimit(2);
    } catch {
      if (request.current === ticket) setFailed(true);
    } finally {
      if (request.current === ticket) {
        cancel();
        setBusy(false);
      }
    }
  }, [tasks, names, paused, applyTeamTasks, cancel]);

  // No extra read on first paint. Suspend timers entirely while away.
  // A manual comparison or a quick return starts a fresh interval.
  const latest = useRef(run);
  useEffect(() => { latest.current = run; }, [run]);
  useEffect(() => {
    if (paused) return;
    let away = document.visibilityState !== 'visible';
    let timer: number;
    function poll(minimumGap = interval) {
      if (away || document.visibilityState !== 'visible') return;
      const remaining = Math.ceil(lastRead.current + minimumGap - performance.now());
      if (remaining > 0) {
        timer = window.setTimeout(() => poll(minimumGap), remaining);
        return;
      }
      void latest.current();
      timer = window.setTimeout(poll, interval);
    }
    function leave() {
      away = true;
      window.clearTimeout(timer);
      cancel();
      setBusy(false);
    }
    function back() {
      if (!away || document.visibilityState !== 'visible') return;
      away = false;
      poll(returnDelay);
    }
    function visibility() { if (document.visibilityState === 'visible') back(); else leave(); }
    if (!away) timer = window.setTimeout(poll, interval);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', leave);
    window.addEventListener('focus', back);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', back);
    };
  }, [paused, cancel]);

  const stale = check && check.loaded !== tasks;
  const current = failed || stale ? undefined : check;
  const changes = current?.changes || [];
  const warning = failed || (stale && check.changes.length > 0) || !!current?.issue || changes.length > 0;
  const time = current && clock.format(current.at);
  const title = failed ? 'Could not verify team tasks' : stale && check.changes.length ? 'This task list changed'
    : current?.issue ? 'Task list needs review' : changes.length ? changes.length + (changes.length === 1 ? ' task differs' : ' tasks differ')
    : current?.outcome === 'applied' ? 'Tasks updated at ' + time : current ? 'Tasks matched at ' + time : 'Team tasks';
  const hint = refreshIssue ? 'Verify the workspace before checking tasks.'
    : paused ? 'Check paused until saves are confirmed.'
    : busy ? 'Checking saved tasks…' : failed || stale && check.changes.length ? 'Check again before relying on this list.'
    : current?.issue ? (current.issue === 'missing' ? 'A task was missing from the latest check. ' : 'A file is missing from this tab. ') +
      'Save drafts and reload to verify.'
    : changes.length ? (current?.outcome === 'changed-again' ? 'Tasks changed again. Review the latest details.'
      : 'Compared at ' + time + '. This tab still shows the earlier list.')
    : 'Checks every minute here. See Agenda for appointments.';

  return <section className="team-check" aria-label="Team task check" data-warning={!!warning} data-simple={!warning && !current && !paused && !busy}>
    <div className="team-check-head">
      <div role="status"><strong>{title}</strong><span>{hint}</span></div>
      <button type="button" aria-label="Refresh tasks" title={hint} disabled={paused || busy} onClick={() => void run()}>
        <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 7a6.5 6.5 0 1 0 .3 5M16 2.8V7h-4.2"/>
        </svg>Refresh tasks</button>
    </div>
    {!!changes.length && <>
      <ul aria-label="Task differences">
        {changes.slice(0, limit).map(change => <li key={change.after?.id || change.before?.id}>
          <strong>{change.kind}</strong>
          <Difference change={change} names={names}/>
        </li>)}
      </ul>
      <div className="team-check-actions">
        {limit < changes.length && <button type="button" onClick={() => setLimit(n => n + 10)}>Show more changes</button>}
        {!current?.issue && <button className="team-apply" type="button" disabled={busy || paused}
          onClick={() => void run(current)}>Apply updated tasks</button>}
      </div>
    </>}
  </section>;
}
