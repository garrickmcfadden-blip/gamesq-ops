'use client';

import { useMemo } from 'react';
import { dayGap, localDay } from '@/lib/calendar-day';
import { directoryTasks, type DirectoryTask } from '@/lib/directory-tasks';
import { isOpenMatter } from '@/lib/open-matter';
import type { Matter, Task } from '@/lib/types';
import { identityLabel, identityName, type IdentityCheck } from '@/lib/file-identity';
import { IdentitySummary } from './identity-summary';

type DirectoryProps = {
  matters: readonly Matter[];
  identities?: ReadonlyMap<string,IdentityCheck>;
  tasks: readonly Task[];
  today: string;
  sort: 'client' | 'priority' | 'statute' | 'value';
  onOpen: (id: string, section?: 'Tasks', taskId?: string) => void;
};

const calendarDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
const localTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const formatDay = (day: string) => calendarDate.format(new Date(day + 'T12:00:00Z'));

function matterDescription(matter: Matter, separateClaim:boolean) {
  const title = matter.title.trim();
  const client = matter.client.trim();
  const tail = title.slice(client.length);
  const distinct = client && title.toLowerCase().startsWith(client.toLowerCase()) && (!tail || /^\s*[:|·–—-]/.test(tail))
    ? tail.replace(/^[\s:|·–—-]+/, '') : title;
  const detail=distinct || matter.claimNumber;
  return [matter.stage, separateClaim && detail===matter.claimNumber?.trim() ? '' : detail].filter(Boolean).join(' · ');
}

function dueLabel({ day, time, task }: DirectoryTask, today: string) {
  if (!day) return task.due || 'No due date';
  const date = day === today ? 'Due today' : (day < today ? 'Overdue · ' : 'Due ') + formatDay(day);
  return time === undefined ? date : date + ', ' + localTime.format(time);
}

function NextStep({ matter, next, today, onOpen, identity }: Pick<DirectoryProps, 'today' | 'onOpen'> & {
  matter: Matter; next?: DirectoryTask; identity?:IdentityCheck;
}) {
  const action = matter.nextAction?.trim();
  if (!next) return <>
    <span className="directory-action">{action || 'No next action'}</span>
    <span className="directory-meta">{matter.owner || 'Unassigned'}</span>
  </>;

  const { task, count, urgency } = next;
  return <>
    <button type="button" className="directory-task" onClick={event => {
      event.stopPropagation();
      onOpen(matter.id, 'Tasks', task.id);
    }}>
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M5 4H3v13h14V9" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M8 12 17 3m-7 0h7v7" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
      <span>
        <span className="sr-only">Open task for {identity ? identityLabel(matter,identity) : matter.client} </span>
        <span className="directory-action">{task.title}</span>
        <span className="directory-meta">
          <span className={urgency >= 100 ? 'directory-overdue' : urgency === 90 ? 'directory-today' : ''}>
            {dueLabel(next, today)}
          </span>
          {' · '}{task.owner || 'Unassigned'}
          {count > 1 && <span> · +{count - 1} more</span>}
        </span>
      </span>
    </button>
    {action && action !== task.title.trim() && <span className="directory-meta">Next action · {action}</span>}
  </>;
}

function MatterRow({ matter, today, next, sort, onOpen, identities }: Omit<DirectoryProps, 'matters' | 'tasks'> & {
  matter: Matter; next?: DirectoryTask;
}) {
  const open = isOpenMatter(matter);
  const check=identities?.get(matter.id);
  const shared=check?.overlap && check.matter.id===matter.id ? check : undefined;
  const name=(shared ? identityName(matter.client) : matter.client) || 'Name missing';
  const day = localDay(matter.statute?.slice(0, 10));
  const near = open && day && dayGap(today, day) <= 14;
  const statute = day ? <time dateTime={day} className={near ? 'directory-near' : undefined}>{formatDay(day)}</time>
    : <span className="directory-missing">{matter.statute || 'Not recorded'}</span>;
  const value = matter.value?.trim() || <span className="directory-missing">Not recorded</span>;
  const source = matter.sourceType?.trim() || 'Not recorded';
  const status = matter.archived && matter.status?.toLowerCase() !== 'archived'
    ? ['Archived', matter.status].filter(Boolean).join(' · ') : matter.status;
  return <tr data-open={open} onClick={() => onOpen(matter.id)}>
    <td className="directory-client">
      <button type="button" className="workspace-matter-link"
        aria-label={shared ? 'Open matter '+identityLabel(matter,shared) : `Open matter ${matter.title} for ${name}`}
        onClick={event => { event.stopPropagation(); onOpen(matter.id); }}>
        <span className="directory-name">{name}</span>
        <span className="directory-meta">{matterDescription(matter,!!shared)}</span>
        {shared && <IdentitySummary identity={shared}/>}
      </button>
    </td>
    <td className="directory-standing">
      <span className="directory-priority" data-priority={matter.priority}>{matter.priority}</span>
      {status && <span className="directory-meta">{status}</span>}
    </td>
    <td className="directory-step">
      <NextStep matter={matter} next={next} today={today} onOpen={onOpen} identity={shared}/>
    </td>
    <td className="directory-statute">
      {statute}
      {near && <span className="directory-meta">Check calendar</span>}
    </td>
    <td className="directory-value">
      {value}
      <span className="directory-meta">{source}</span>
    </td>
    <td className="directory-facts" onClick={event => event.stopPropagation()}>
      <details>
        <summary>
          <span>{sort === 'value' ? <>Value · {value}</> : <>Statute · {statute}</>}</span>
          <span className="directory-toggle">Details<span className="sr-only"> for {shared ? identityLabel(matter,shared) : name}</span>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </span>
        </summary>
        <dl>
          <div><dt>Matter owner</dt><dd>{matter.owner || 'Unassigned'}</dd></div>
          <div><dt>Source</dt><dd>{source}</dd></div>
          {sort === 'value' ? <div><dt>Statute</dt><dd>{statute}</dd></div>
            : <div><dt>Projected value</dt><dd>{value}</dd></div>}
          {matter.claimNumber && <div><dt>Claim number</dt><dd>{matter.claimNumber}</dd></div>}
        </dl>
      </details>
    </td>
  </tr>;
}

export function MatterDirectory({ matters, identities, tasks, today, sort, onOpen }: DirectoryProps) {
  const nextByMatter = useMemo(() => directoryTasks(tasks, today), [tasks, today]);
  if (!matters.length) return <p className="directory-empty" role="status">No matters match the current filters.</p>;
  return <div className="directory-list">
    <table aria-label="Matters">
      <thead><tr>
        <th scope="col" aria-sort={sort === 'client' ? 'ascending' : undefined}>Client &amp; matter</th>
        <th scope="col" aria-sort={sort === 'priority' ? 'descending' : undefined}>Priority</th>
        <th scope="col">Next step</th>
        <th scope="col" className="directory-statute" aria-sort={sort === 'statute' ? 'ascending' : undefined}>Statute</th>
        <th scope="col" className="directory-value" aria-sort={sort === 'value' ? 'descending' : undefined}>Value / source</th>
        <th scope="col" className="directory-facts">File details</th>
      </tr></thead>
      <tbody>{matters.map(matter => <MatterRow key={matter.id} matter={matter} identities={identities} today={today} sort={sort}
        next={matter.archived ? undefined : nextByMatter.get(matter.id)} onOpen={onOpen}/>)}</tbody>
    </table>
  </div>;
}
