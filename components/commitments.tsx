'use client';

import { useEffect, useMemo, useState } from 'react';
import { commitmentsForToday, type Commitment } from '@/lib/commitments';
import { taskFileDetails, type IdentityCheck } from '@/lib/file-identity';
import { TeamCommitments } from './team-commitments';
import { useMissionControl } from '@/lib/store';

type Actions = {
  identities:ReadonlyMap<string,IdentityCheck>;
  open: (matterId: string, section: 'Tasks' | 'Dates & records', taskId?: string) => void;
  blocked: (id: string) => boolean;
  agenda: () => void;
};

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const pageSize = 4;

function Timing({ item, overdue }: { item: Commitment; overdue: boolean }) {
  if (overdue && item.kind === 'task') {
    const age = item.lateDays;
    return <span className="commit-time">
      <b>{age ? age + (age === 1 ? ' day late' : ' days late') : 'Overdue'}</b>
      {item.day ? <time dateTime={item.day}>{date.format(new Date(item.day + 'T12:00:00Z'))}</time> : <small>Check date</small>}
    </span>;
  }
  const label = item.kind === 'task' ? 'Task' :
    item.timing === 'next' ? 'Next event' : item.timing === 'earlier' ? 'Earlier event' : 'Event';
  return <span className="commit-time">
    {item.at === undefined ? <b>No time</b> : <time dateTime={new Date(item.at).toISOString()}>{clock.format(item.at)}</time>}
    <small>{label}</small>
  </span>;
}

function Group({ items, overdue, open, blocked, agenda, identities }: Actions & { items: Commitment[]; overdue: boolean }) {
  const { taskSaves, updateTaskStatus } = useMissionControl();
  const [expanded, setExpanded] = useState(false);
  // Always surface the next event, even with a long list of pending work.
  const visible = expanded ? items : items.filter((item, i) =>
    i < pageSize || (item.kind === 'event' && item.timing === 'next'));
  const title = overdue ? 'Overdue tasks' : 'Team schedule';
  return <div className="commit-group" data-overdue={overdue}>
    <header>
      <h2>{title} <span>{items.length}</span></h2>
      {overdue ? <TeamCommitments/> :
        <button type="button" onClick={agenda}>Full agenda <span aria-hidden="true">→</span></button>}
    </header>
    {!items.length && <p>No {overdue ? 'overdue tasks on open matters.' : 'events or tasks scheduled for today.'}</p>}
    <ul aria-label={title}>
      {visible.map((item,i) => {
        const details=taskFileDetails(identities.get(item.matterId || ''));
        const contextId=details ? 'commit-'+(overdue?'late':'today')+'-'+i : undefined;
        const task = item.kind === 'task';
        const state = task && taskSaves.updates[item.id];
        return <li key={item.kind + item.id} data-kind={item.kind} data-timing={task ? undefined : item.timing}>
          <button type="button" className="commit-open" onClick={() => {
            if (task) open(item.matterId, 'Tasks', item.id);
            else if (item.matterId) open(item.matterId, 'Dates & records');
            else agenda();
          }}>
            <Timing item={item} overdue={overdue}/>
            <span className="commit-work">
              <strong>{item.title}</strong>
              <span>{item.client}{task && <> · <b><span className="sr-only">Owner </span>{item.owner}</b></>}</span>
              {details && <span id={contextId} className="task-file-details">{details}</span>}
            </span>
            {!task && <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="m7 4 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>}
          </button>
          {task && <button className="commit-done" type="button" disabled={blocked(item.id)}
            aria-label={'Mark done · ' + item.title + ' for ' + item.client} aria-describedby={contextId}
            onClick={() => void updateTaskStatus(item.id, 'done')}>
            {state === 'saving' ? 'Saving' : state === 'unverified' ? 'Check save' : 'Done'}
          </button>}
        </li>;
      })}
    </ul>
    {(visible.length < items.length || (expanded && items.length > pageSize)) &&
      <button type="button" className="commit-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Show fewer' : 'Show all ' + items.length} {overdue ? 'overdue tasks' : 'scheduled items'}
      </button>}
  </div>;
}

export function Commitments({ today, ...actions }: Actions & { today: string }) {
  const { matters, events, tasks } = useMissionControl();
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  useEffect(() => {
    const sync = () => setMinute(Math.floor(Date.now() / 60_000));
    const timer = window.setInterval(sync, 15_000);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  const { schedule, overdue } = useMemo(() => commitmentsForToday(matters, tasks, events, today, minute * 60_000),
    [matters, tasks, events, today, minute]);

  return <section className="commitments" aria-label="Team commitments">
    <div className="commit-columns">
      <Group items={schedule} overdue={false} {...actions}/>
      <Group items={overdue} overdue {...actions}/>
    </div>
  </section>;
}
