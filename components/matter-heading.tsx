'use client';

import { useId, useRef } from 'react';
import type { Matter, Task } from '@/lib/types';
import { directoryTasks } from '@/lib/directory-tasks';
import { localDay } from '@/lib/calendar-day';
import { identityName, type IdentityCheck } from '@/lib/file-identity';
import { IdentitySummary } from './identity-summary';

type Props = {
  matter: Matter;
  identity?: IdentityCheck;
  tasks: Task[];
  today: string;
  contact: () => void;
  openTask: (taskId: string) => void;
  archive: () => void;
};

const dateFormat = new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', year:'numeric',timeZone:'UTC'});
function due(task: Task, today: string) {
  const date = localDay(task.due);
  if (!date) return '';
  const text = date === today ? 'Today' : dateFormat.format(new Date(date+'T12:00:00Z'));
  return text + (task.due.length > 10 ? ' · ' + new Date(task.due).toLocaleTimeString('en-US', {hour:'numeric',minute:'2-digit'}) : '');
}

export function MatterHeading({ matter, identity, tasks, today, openTask, archive, contact }: Props) {
  const menu = useRef<HTMLDetailsElement>(null);
  const summaryId=useId();
  const shared=identity?.overlap && identity.matter.id===matter.id ? identity : undefined;
  const first = directoryTasks(tasks, today).get(matter.id);
  const next = first?.day && !matter.archived ? first.task : undefined;
  const overdue = next && localDay(next.due)! < today;
  const hasSeparateAction = matter.nextAction && (!next || next.title.toLowerCase().trim() !== matter.nextAction.trim().toLowerCase());
  const rest = matter.title.slice(matter.client.length);
  const description = matter.title.toLowerCase().startsWith(matter.client.toLowerCase()) &&
    (!rest || /^\s*[:|·–—-]/.test(rest)) ? rest.replace(/^[\s:|·–—-]+/, '') : matter.title;
  const label=shared ? identityName(matter.client) : matter.client || matter.title;
  const title=shared && description.trim()===matter.claimNumber?.trim() ? '' : description;
  return <>
    <div className="workspace-matter-heading file-heading">
      <div>
        <h2 id="matter-workspace-title" tabIndex={-1} aria-describedby={shared ? summaryId : undefined}>{label || 'Name missing'}</h2>
        <p>{[title,matter.stage, matter.owner || 'Unassigned',matter.archived?'Archived':''].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="file-heading-actions">
        <button type="button" className="file-contact" onClick={contact}>Contact</button>
        <details ref={menu} onBlur={e=>{
          if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open=false;
        }} onKeyDown={e=>{
          if (e.key==='Escape') {
            e.currentTarget.open=false;
            e.currentTarget.querySelector('summary')?.focus();
          }
        }}>
          <summary aria-label="More matter actions" title="More matter actions">
            <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
              <circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/>
            </svg>
          </summary>
          <div>
            <button type="button" onClick={()=>{
              if(menu.current){menu.current.open=false;menu.current.querySelector('summary')?.focus();}
              archive();
            }}>{matter.archived?'Restore Matter':'Archive Matter'}</button>
          </div>
        </details>
      </div>
      {shared && <IdentitySummary identity={shared} id={summaryId}/>}
    </div>
    <div className="file-next">
      {next && <button type="button" data-late={overdue} onClick={()=>openTask(next.id)}>
        <span>{overdue?'Overdue task':'Next task'} · {next.owner||'Unassigned'} · {due(next,today)}</span>
        <strong>{next.title}<span aria-hidden="true"> ›</span></strong>
      </button>}
      {(hasSeparateAction || !next) && <div><span>Next action · {matter.owner || 'Unassigned'}</span>
        <strong>{matter.nextAction || 'Confirm the next step'}</strong></div>}
      {matter.blocker && <div><span>Waiting on</span><strong>{matter.blocker}</strong></div>}
    </div>
  </>;
}
