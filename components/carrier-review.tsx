'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAttorneyView } from './auth-gate';
import type { BriefRow } from '@/lib/daily-brief';
import { useMissionControl } from '@/lib/store';
import { carrierSources } from '@/lib/carrier-sources';
import { historyDate } from '@/lib/matter-history';
import { localDay } from '@/lib/calendar-day';

type Destination = 'History'|'Dates & records'|'Tasks';
type Props = { row:BriefRow; today:string; open:(id:string,destination:Destination)=>void };
const taskTitle='Check records and bills';

export function CarrierReview({row,today,open}:Props) {
  const attorney=useAttorneyView();
  const [reading,setReading]=useState(false);
  const {receipt,matter}=row;
  if(!attorney || !receipt || receipt.matterId!==matter.id)return null;
  const count=receipt.conflicts.length;
  return <div className="carrier-entry" data-conflict={count>0}>
    {count>0&&<p><b>Check before relying on the file</b>
      {count} open provider {count===1?'request overlaps':'requests overlap'} a category marked complete.</p>}
    <button type="button" aria-haspopup="dialog" onClick={()=>setReading(true)}>
      Review carrier evidence <span aria-hidden="true">→</span>
    </button>
    {reading&&createPortal(<Evidence key={matter.id} row={row} today={today} open={open} close={()=>setReading(false)}/>,document.body)}
  </div>;
}

function Evidence({row,today,open,close}:Props & {close:()=>void}) {
  const {matter,receipt,carrier,care}=row;
  const {activity,tasks,taskSaves,createTask,pendingWrites,refreshIssue,reviewMoves}=useMissionControl();
  const dialog=useRef<HTMLDialogElement>(null);
  const [filter,setFilter]=useState<'all'|'later'|'check'>('all');
  const [limit,setLimit]=useState(4);
  const [due,setDue]=useState('');
  const [message,setMessage]=useState('');
  const [saving,setSaving]=useState(false);
  const sources=useMemo(()=>carrierSources(matter,activity,today,carrier),[matter,activity,today,carrier]);
  const since=sources.filter(entry=>entry.relation==='later');
  const check=sources.filter(entry=>entry.relation==='same'||entry.relation==='unknown');
  const list=filter==='later'?since:filter==='check'?check:sources;
  const relevant=tasks.find(t=>t.matterId===matter.id && t.status!=='done' && t.owner.trim().toLowerCase()==='garrick' &&
    t.title.trim().toLowerCase()===taskTitle.toLowerCase());
  const unverified=refreshIssue || pendingWrites || !!reviewMoves.notice;
  const blocked=!!relevant || unverified || saving || !taskSaves.ready || taskSaves.busy || taskSaves.recovery.length>=32 || taskSaves.creation!=='idle';

  useEffect(()=>{
    const node=dialog.current;
    if(!node)return;
    const prev=document.body.style.overflow;
    document.body.style.overflow='hidden';
    node.showModal();
    return ()=>{document.body.style.overflow=prev;if(node.open)node.close();};
  },[]);

  if(!receipt)return null;
  const go=(where:Destination)=>{close();open(matter.id,where);};
  async function assign(){
    if(blocked || !due || localDay(due)!==due || due<today)return;
    setSaving(true);
    const ok=await createTask({matterId:matter.id,title:taskTitle,owner:'Garrick',
      due:due+'T09:00:00',priority:'medium',status:'open'},'brief');
    setSaving(false);
    setMessage(ok?'Review task verified for '+historyDate(due)+'.':'Save unconfirmed. Close this review and check task status.');
  }

  return <dialog className="carrier-sheet" aria-label="Carrier evidence review" ref={dialog}
    onCancel={e=>{e.preventDefault();if(!saving)close();}}>
    <header>
      <div>
        <p>Attorney review <span>· {matter.stage}</span></p>
        <h2>{matter.client}</h2>
        <span>{matter.claimNumber || matter.title}</span>
      </div>
      <button type="button" disabled={saving} aria-label="Close evidence review" onClick={close}>×</button>
    </header>
    <div className="carrier-scroll">
      <section className="carrier-questions">
        <h3>What changed for this person?</h3>
        <p>Compare the client’s account with a dated report or itemized bill. What evidence could change your assessment?</p>
      </section>

      {unverified&&<p className="carrier-uncertain" role="alert">Some changes still need verification. Check the source before relying on these entries.</p>}
      <div className="carrier-stats">
        <div><span>Last carrier update</span><strong>{carrier?historyDate(carrier):'Unconfirmed'}</strong></div>
        <div><span>Records</span><strong>{receipt.recordsComplete?'Marked complete':'Unconfirmed'}</strong></div>
        <div><span>Bills</span><strong>{receipt.billsComplete?'Marked complete':'Unconfirmed'}</strong></div>
      </div>
      {receipt.conflicts.length>0&&<section className="carrier-conflicts" aria-label="Check open requests">
        <h3>Check the open request{receipt.conflicts.length===1?'':'s'}</h3>
        {receipt.conflicts.map(c=><div key={c.id}>
          <strong>{c.provider} · {c.subject}</strong>
          <p>Marked complete · {c.categories.join(' and ')}</p>
          {c.next&&<p>Next step on file · {c.next}</p>}
        </div>)}
        <p>Verify what arrived and whether the request is still current. An open request alone cannot establish what is missing.</p>
        <button type="button" onClick={()=>go('Tasks')}>View waiting items →</button>
      </section>}
      <div className="carrier-checks">
        <div>
          {receipt.firstOrderDays!==undefined&&<p>First order on file · {historyDate(receipt.firstOrderDay)} ({receipt.firstOrderDays} {receipt.firstOrderDays===1?'day':'days'} ago)</p>}
          {receipt.dateIssue&&<p>Verify the file’s first order date.</p>}
          {care?.scheduled&&<p>Scheduled visit · {historyDate(care.scheduled)}. Verify attendance separately.</p>}
        </div>
        <button type="button" onClick={()=>go('Dates & records')}>Check dates →</button>
      </div>

      <section className="carrier-log" aria-label="Notes and activity">
        <h3>Notes and activity</h3>
        <p>{carrier?'Compare log dates with the recorded update. Same-day order is unknown.':'No update date is confirmed. Check the carrier history before comparing changes.'} A log entry cannot establish what was sent.</p>
        {carrier&&<div role="group" aria-label="Filter by log date">
          {([['all','All',sources],['later','Logged since',since],['check','Same day or unclear',check]] as const).map(([key,name,entries])=>
            <button key={key} type="button" aria-pressed={filter===key} onClick={()=>{setFilter(key);setLimit(4);}}>{name} <b>{entries.length}</b></button>)}
        </div>}
        {list.slice(0,limit).map(source=><details key={source.id}>
          <summary><span><b>{source.kind}</b>
            <small>Logged {source.loggedDay?historyDate(source.loggedDay):'date unclear'}
              {source.reportedDay&&' · Reported '+historyDate(source.reportedDay)}</small>
            <span className="carrier-excerpt">{source.body}</span>
          </span></summary>
          <blockquote>{source.body}</blockquote>
        </details>)}
        {!list.length&&<p>No matching entries. Check the underlying file.</p>}
        <div className="carrier-links">
          {list.length>limit&&<button type="button" onClick={()=>setLimit(n=>n+8)}>Show more entries</button>}
          <button type="button" onClick={()=>go('History')}>Full history →</button>
        </div>
      </section>
      <section className="carrier-next">
        <h3>{taskTitle}</h3>
        {relevant?<p>Garrick already has this task · {localDay(relevant.due)?historyDate(localDay(relevant.due)):'Check due date'}.</p>:
          <><p>Save one shared task for Garrick at 9 AM local time. No note text is included. Nothing is sent to the carrier.</p>
            <div><label>Review date<input type="date" min={today} value={due} disabled={blocked}
              onChange={e=>{setDue(e.target.value);setMessage('');}}/></label>
              <button type="button" disabled={blocked || !due || due<today} onClick={()=>void assign()}>{saving?'Verifying…':'Save review task'}</button>
            </div></>}
        {!!message&&<p role="status">{message}</p>}
      </section>
    </div>
  </dialog>;
}
