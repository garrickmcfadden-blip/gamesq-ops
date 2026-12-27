'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAttorneyView } from '@/components/auth-gate';
import { localDay } from '@/lib/calendar-day';
import { historyDate } from '@/lib/matter-history';
import { defaultOrderDays, recordsAging, requestGroups, requestTaskMatches, requestTaskTitle, type AgeGroup, type RecordsRow, type RequestRow } from '@/lib/records-aging';
import { readRequestDate, requestAgeLabel, setRequestDate } from '@/lib/request-age';
import { receiptIndex } from '@/lib/receipt-review';
import { useMissionControl } from '@/lib/store';

type Actions = { open: (id: string) => void; onTask: (id: string, title?:string, requestId?:string) => void };
export type RequestPosition = {
  requestId:string;owner:string;days:string;query:string;group:AgeGroup|'all';limit:number;
};
type Props = Actions & {
  position?:RequestPosition;
  today: string;
  openRequest: (matterId: string, waitingId: string, position: RequestPosition) => void;
  openTask: (matterId: string, taskId: string, position: RequestPosition) => void;
};

function Order({ row, today, open, onTask }: Actions & { row: RecordsRow; today: string }) {
  return <article data-matter-id={row.matterId} aria-label={row.client}>
    <div className="records-age">
      <span>First order</span>
      <strong>{row.days !== undefined ? row.days + (row.days === 1 ? ' day' : ' days')
        : row.dateIssue === 'future' ? 'Future date' : row.dateIssue === 'invalid' ? 'Invalid date' : 'No date'}</strong>
      {row.day && <time dateTime={row.day}>{historyDate(row.day)}</time>}
    </div>
    <div className="records-case">
      <h3>{row.client}</h3>
      {row.claim && row.claim !== row.client && <small>{row.claim}</small>}
      <p>Owner · <b>{row.owner}</b></p>
      <p>Next · {row.next || 'Verify the next step'}</p>
    </div>
    <div className="records-items">
      <div className="records-flags">
        <span data-complete={row.recordsComplete}>Records {row.recordsComplete ? 'complete' : 'unconfirmed'}</span>
        <span data-complete={row.billsComplete}>Bills {row.billsComplete ? 'complete' : 'unconfirmed'}</span>
      </div>
      {!row.providers.length && <p>No provider contact on file.</p>}
      {row.providers.map(provider => <div key={provider.name} className="records-provider">
        <p>Provider · <b>{provider.name}</b></p>
        {provider.requests.length ? provider.requests.map((request, i) => <div key={i}>
          <p>Waiting on · <b>{request.subject}</b></p>
          <small>Receipt unconfirmed · {request.requestedOn ? requestAgeLabel(setRequestDate('',request.requestedOn), today) : 'Request date unknown'}</small>
          {request.next && request.next !== row.next && <p>{request.next}</p>}
        </div>) : <p>No waiting item matched by name.</p>}
      </div>)}
    </div>
    <div className="records-buttons">
      <button type="button" aria-label={'Dates & records for ' + row.client} onClick={() => open(row.matterId)}>Dates &amp; records</button>
      <button type="button" aria-label={'Add dated task for ' + row.client} onClick={() => onTask(row.matterId)}>Add dated task</button>
    </div>
  </article>;
}

function RequestList({ requests, unmatched, today, threshold, owner, position, openRequest, openTask, onTask }:
  Pick<Props,'today'|'position'|'openRequest'|'openTask'|'onTask'> & {
  owner:string;
  requests: RequestRow[];
  unmatched: RequestRow[];
  threshold: number;
}) {
  const [query,setQuery] = useState(position?.query ?? '');
  const [group,setGroup] = useState<AgeGroup|'all'>(position?.group ?? 'all');
  const [limit,setLimit] = useState(position?.limit ?? 8);
  const [backId,setBackAt]=useState(position?.requestId);
  const backAt=position && backId;
  const target=useRef<HTMLElement>(null);
  const notice=useRef<HTMLParagraphElement>(null);
  function remember(requestId:string):RequestPosition {
    return {requestId,query,owner,group,days:String(threshold),limit};
  }
  useEffect(()=>{
    if(!backAt) return;
    const el=target.current ?? notice.current;
    el?.focus({preventScroll:true});
    el?.scrollIntoView({block:'center'});
  },[backAt]);
  const {tasks} = useMissionControl();
  const followUps = useMemo(()=>requestTaskMatches(requests,tasks),[requests,tasks]);
  const groups = requestGroups(requests,threshold,query);
  const others = requestGroups(unmatched,threshold,query).all;
  const period = threshold + (threshold === 1 ? ' day' : ' days');
  const buttons = [['all','All'],['over','Over '+period],['within',period+' or less'],['unknown','Date unknown']] as const;
  const items = groups[group];
  const returned=backAt ? items.findIndex(row=>row.id===backAt) : 0;
  const page = items.slice(0,Math.max(limit,returned+1));
  const otherMatch=!!backAt && others.some(row=>row.id===backAt);
  return <>
    <div className="request-find">
      <input type="search" aria-label="Search requests" placeholder="Provider, client, claim or item" value={query}
        onChange={e=>{ setBackAt(undefined);setQuery(e.target.value); setLimit(8); }}/>
      <p>Check outstanding requests even when the file is marked complete.</p>
    </div>
    <div className="records-tabs request-tabs" role="group" aria-label="Age by provider request">
      {buttons.map(([id,label])=><button type="button" key={id} aria-pressed={group===id}
        onClick={()=>{setBackAt(undefined);setGroup(id);setLimit(8);}}><span>{label}</span> <strong>{groups[id].length}</strong></button>)}
    </div>
    <div className="records-note">
      <p role="status">{items.length} {items.length===1?'request':'requests'} · Exact provider names on each file.</p>
      <p>Only exact task titles match. Check for differently named tasks before adding one.</p>
    </div>
    {returned===-1 && <p className="request-returned" tabIndex={-1} ref={notice} role="status">
      {otherMatch ? 'This request appears under Other recipients. Verify the provider name.' :
        'This request is outside the current results. Review the filters or check the file.'}
    </p>}
    {page.map(row=>{
      const { day, previous } = readRequestDate(row.age);
      const matches=followUps.get(row.id);
      return <article className="provider-request" ref={backAt===row.id?target:undefined} tabIndex={backAt===row.id?-1:undefined} key={row.id} aria-label={row.provider+' · '+row.subject+' · '+row.client}>
        <div className="records-age" data-over={row.days!==undefined && row.days>threshold}>
          <span>Request</span>
          <strong>{row.days===undefined ? (day ? 'Check date' : 'Undated') :
            row.days===0 ? 'Today' : row.days+(row.days===1?' day':' days')}</strong>
          {day && <time dateTime={day}>{historyDate(day)}</time>}
        </div>
        <div className="records-case">
          <h3>{row.provider}</h3>
          <p>{row.subject}</p>
          <span className="provider-receipt">Receipt unconfirmed</span>
          {row.next && <p>Next · {row.next}</p>}
          {previous.trim() && !day && <small>Recorded label “{previous}”</small>}
        </div>
        <div className="records-items">
          <b>{row.client}</b>{row.claim && row.claim!==row.client && <small>{row.claim}</small>}
          <p>File owner · {row.owner}</p>
          <p>First order · {row.firstOrder ? historyDate(row.firstOrder) : 'Unknown'}</p>
          {day && row.firstOrder && day<row.firstOrder && <small>Request predates first order. Check both dates.</small>}
          {(row.recordsComplete || row.billsComplete) && <small>
            File marks {row.recordsComplete && row.billsComplete ? 'records and bills' : row.recordsComplete ? 'records' : 'bills'} complete.
          </small>}
        </div>
        <div className="records-buttons">
          <button type="button" onClick={()=>openRequest(row.matterId,row.id,remember(row.id))}>Open request</button>
          {matches ? matches.map(task=>{
            const day=localDay(task.due);
            const detail='request-task-'+row.id+'-'+task.id;
            return <button key={task.id} className="provider-task" type="button" aria-label="Open task"
              aria-describedby={detail} onClick={()=>openTask(row.matterId,task.id,remember(row.id))}>
              Open task
              <span id={detail}>{task.owner?.trim() || 'Owner missing'} · {day
                ? <>Due <time dateTime={day}>{historyDate(day)}</time></>
                : !task.due || task.due==='No due date' ? 'No due date' : 'Check date'}</span>
            </button>;
          }) : <button type="button" onClick={()=>onTask(row.matterId,requestTaskTitle(row),row.id)}>Add dated task</button>}
        </div>
      </article>;
    })}
    {items.length===0 && <p className="records-message">No matching provider requests in this group.</p>}
    {items.length>page.length && <button type="button" className="records-more" onClick={()=>setLimit(page.length+10)}>Show more ({items.length-page.length} remaining)</button>}
    {others.length>0 && <details className="other-requests" open={otherMatch || undefined}>
      <summary>Other recipients · {others.length}</summary>
      <p>These waiting items have no matching provider name on this file. They include all ages.</p>
      <ul>{others.map(row=><li key={row.id}>
        <div><b>{row.provider}</b> · {row.subject}<p>{row.client} · {row.claim}</p><p>{requestAgeLabel(row.age,today)}</p></div>
        <button type="button" onClick={()=>openRequest(row.matterId,row.id,remember(row.id))}>Open item</button>
      </li>)}</ul>
    </details>}
  </>;
}

export function RecordsAging(props: Props) {
  const attorney = useAttorneyView();
  return attorney ? <AgingPanel {...props}/> : null;
}

function AgingPanel({ today, open, openRequest, openTask, onTask, position }: Props) {
  const { matters, milestones, contacts, waitingOn } = useMissionControl();
  const [back,setBack]=useState(position);
  const [byRequest, setByRequest] = useState(!!position);
  const [days, setDays] = useState(position?.days ?? String(defaultOrderDays));
  const [owner, setOwner] = useState(position?.owner ?? '');
  const [group, setGroup] = useState<AgeGroup>('over');
  const [limit, setLimit] = useState(5);
  const threshold = /^\d+$/.test(days) ? Number(days) : NaN;
  const valid = Number.isSafeInteger(threshold);
  const report = useMemo(() => recordsAging({ matters, milestones, contacts, waitingOn }, today,
    valid ? threshold : defaultOrderDays, owner), [matters, milestones, contacts, waitingOn, today, valid, threshold, owner]);
  const checks=useMemo(()=>{
    const byFile=receiptIndex(matters,{milestones,contacts,waitingOn},today);
    return matters.flatMap(matter=>{
      const review=byFile.get(matter.id);
      if(!review?.conflicts.length||owner&&owner!==(matter.owner?.trim()||'Unassigned'))return [];
      return [{matter,review}];
    }).sort((a,b)=>a.matter.client.localeCompare(b.matter.client));
  },[matters,milestones,contacts,waitingOn,today,owner]);
  const period = threshold + (threshold === 1 ? ' day' : ' days');
  const options: [AgeGroup, string][] = [['over', 'Over ' + period], ['within', period + ' or less'], ['unknown', 'Date unknown']];
  const rows = report?.[group] || [];
  return <section className="records-aging" data-request-view={byRequest} aria-labelledby="records-aging-title">
    <header>
      <div>
        <h2 id="records-aging-title">Records and bills by age</h2>
        {byRequest ? <p>Age starts when each request was sent.</p> : report && <p>{report.activeCount} open matters checked · {owner && report.scopeCount + ' for ' + owner + ' · '}
          {report.completeCount} marked complete for both</p>}
      </div>
      <div className="records-filters">
        <label>{byRequest?'Days since request':'Days since first order'}
          <input type="number" inputMode="numeric" min={0} step={1} value={days} aria-invalid={!valid}
            onChange={e => { setBack(undefined);setDays(e.target.value); setLimit(5); }}/>
        </label>
        <label>Owner
          <select value={owner} onChange={e => { setBack(undefined);setOwner(e.target.value); setLimit(5); }}>
            <option value="">All owners</option>
            {owner && !report?.owners.includes(owner) && <option>{owner}</option>}
            {report?.owners.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
    </header>
    <div role="group" aria-label="Measure age from" className="request-view">
      <button type="button" aria-pressed={!byRequest} onClick={()=>{setBack(undefined);setByRequest(false);}}>First order by file</button>
      <button type="button" aria-pressed={byRequest} onClick={()=>setByRequest(true)}>Provider requests {report && <strong>{report.requests.length}</strong>}</button>
    </div>
    {!!checks.length&&<details className="receipt-discrepancies">
      <summary>Check completion marks · {checks.length} {checks.length===1?'file':'files'}</summary>
      <p>Across all order dates, these open provider requests overlap a checked category. Check whether the request still applies.</p>
      <ul>{checks.map(({matter,review})=><li key={matter.id}>
        <div><strong>{matter.client} · {matter.claimNumber||matter.title}</strong>
          {review.conflicts.map(c=><p key={c.id}>{c.provider} · {c.subject} · {c.categories.join(' and ')} marked complete</p>)}
        </div>
        <button type="button" onClick={()=>open(matter.id)}>Check file →</button>
      </li>)}</ul>
    </details>}
    {!valid ? <p className="records-message" role="alert">Enter a whole number of days, starting at zero.</p>
      : !report ? <p className="records-message" role="alert">Could not verify today’s date. Check order dates in each file.</p>
      : byRequest ? <RequestList position={back} owner={owner} requests={report.requests} unmatched={report.unmatched} threshold={threshold} today={today}
          openRequest={openRequest} openTask={openTask} onTask={onTask}/>
      : <>
        <div role="group" className="records-tabs" aria-label="First order age">
          {options.map(([id, label]) => <button type="button" key={id} aria-pressed={group === id}
            onClick={() => { setGroup(id); setLimit(5); }}>{label} <strong>{report[id].length}</strong></button>)}
        </div>
        <p className="records-note" role="status">{group === 'unknown'
          ? 'Check whether an order was placed. These files have no usable first order date.'
          : 'Days since the first order on each file. Individual provider requests may be newer. Verify receipt separately.'}</p>
        {rows.slice(0, limit).map(row => <Order key={row.matterId} row={row} today={today} open={open} onTask={onTask}/>)}
        {!rows.length && <p className="records-message">No matching matters in this group.</p>}
        {rows.length > limit && <button type="button" className="records-more" onClick={() => setLimit(n => n + 10)}>
          Show more ({rows.length - limit} remaining)
        </button>}
      </>}
  </section>;
}
