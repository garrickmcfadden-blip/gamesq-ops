'use client';

import { useMemo, useState } from 'react';
import { useMissionControl } from '@/lib/store';
import { groups, readiness, type Group } from '@/lib/readiness';
import { dayGap } from '@/lib/calendar-day';

export function Readiness({today, open, onTask}: {
  today:string;
  open:(id:string)=>void;
  onTask:(id:string)=>void;
}) {
  const {matters,milestones,activity,waitingOn,contacts,thresholds} = useMissionControl();
  const byGroup = useMemo(()=>readiness({matters,milestones,activity,waitingOn,contacts,thresholds},today),
    [matters,milestones,activity,waitingOn,contacts,thresholds,today]);
  const [selection,select] = useState<Group>();
  const [query,search] = useState('');
  const [limit,show] = useState(5);
  const active = selection ?? groups.find(([id])=>byGroup[id].length)?.[0] ?? 'payment';
  const term = query.trim().toLowerCase();
  const entries = byGroup[active].filter(({matter,evidence,gaps})=>
    [matter.client,matter.title,evidence,...gaps].some(v=>v.toLowerCase().includes(term)));
  const title = groups.find(([id])=>id===active)![1];
  return <section className="readiness" aria-labelledby="readiness-title">
    <header><h2 id="readiness-title">Where is work waiting?</h2>
      <p>Counts show open matters in each group. A matter can appear in several groups. Missing entries need verification.</p>
    </header>
    <div className="readiness-grid">
      <div role="group" aria-label="Choose a bottleneck" className="readiness-picker">
        {groups.map(([id,label])=><button type="button" key={id} aria-pressed={id===active}
          onClick={()=>{select(id);search('');show(5);}}>{label} <strong>{byGroup[id].length}</strong></button>)}
      </div>
      <div className="readiness-list">
        <div className="readiness-tools">
          <h3 aria-live="polite">{title} <span>· {entries.length}</span></h3>
          <input type="search" aria-label="Search this group" placeholder="Search this group" value={query}
            onChange={event=>{search(event.target.value);show(5);}}/>
        </div>
        {entries.slice(0,limit).map(({matter,evidence,action,since,gaps})=>{
          const age = since && dayGap(since,today);
          return <article key={matter.id}>
            <div>
              <button type="button" className="readiness-name" onClick={()=>open(matter.id)}>{matter.client}</button>
              <small>{matter.stage} · {matter.title}</small>
            </div>
            <div>
              <p><b>{evidence}</b>{since && <time dateTime={since}> · {new Date(since+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})}
                {age===0?' (today)':age===1?' (yesterday)':' ('+age+' days ago)'}</time>}</p>
              <p>{action}</p>
              {gaps.length>0 && <details><summary>{active==='waiting'?gaps.length+' more waiting':active==='proof'?'Provider requests':'Contact history'}</summary>
                {gaps.map((item,i)=><p key={i}>{item}</p>)}</details>}
            </div>
            <button type="button" className="readiness-task" aria-label={'Add task for '+matter.client} onClick={()=>onTask(matter.id)}>Add task</button>
          </article>;
        })}
        {!entries.length && <p className="readiness-empty">{term?'No matches in this group.':'No matching entries in the current records.'}</p>}
        {entries.length>limit && <button type="button" className="readiness-more" onClick={()=>show(n=>n+10)}>Show more ({entries.length-limit})</button>}
        <p className="readiness-foot">Select a client to open the matter. Dates show recorded steps. Confirm deadlines separately.</p>
      </div>
    </div>
  </section>;
}
