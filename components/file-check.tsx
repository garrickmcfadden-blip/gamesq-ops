'use client';

import { useState } from 'react';
import { type CheckFilter, type FileReview, checkFilters, checkMatches } from '@/lib/file-check';
import { useMissionControl } from '@/lib/store';
import { latestInboundSinceAttempt } from '@/lib/communication-entry';
import { localDay } from '@/lib/calendar-day';
import type { Matter } from '@/lib/types';
import { startReview, type CheckSession } from '@/lib/file-review';
import { ReviewSession } from './review-session';
import { CompareFiles } from './compare-files';
import type { IdentityCheck } from '@/lib/file-identity';
import { TaskPlanAction } from './task-plan-action';

export type CheckView = {active:boolean; filter:CheckFilter; query:string; limit:number;session?:CheckSession};
export const emptyCheck: CheckView = {active:false, filter:'all', query:'', limit:8};
type Open = (id:string, section?:'Details'|'Tasks'|'History'|'Dates & records', focus?:string)=>void;

function fmt(day:string) {
  return new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
}
function time(value:string) {
  const date = new Date(value.replace(' ','T').replace(/([+-]\d{2})$/, '$1:00'));
  if (value.length<=10 || !Number.isFinite(date.getTime())) return '';
  return ' · '+date.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
}

function Conversation({file, today, open, pin}: { file:FileReview; today:string; open:Open; pin:()=>void }) {
  const {matter,history,nextContact,unansweredSince} = file.row;
  const [editing,setEditing] = useState(false);
  const [date,setDate] = useState('');
  const [saved,setSaved] = useState('');
  const {recordTouch,touchState,activity} = useMissionControl();
  const inbound = latestInboundSinceAttempt(activity,matter.id,unansweredSince,today);
  const logged=file.source?.logged;
  const valid = localDay(date)===date && date<=today && (!history.reached || date>history.reached);
  return <div className="check-cell">
    <span className="check-label">Last completed conversation</span>
    <b data-flag={!history.reached}>{history.reached ? fmt(history.reached) : 'Unconfirmed'}</b>
    {logged && logged!==history.reached && <span className="check-log-day">Logged in History · {fmt(logged)}</span>}
    {unansweredSince && <span data-flag>Attempt · {fmt(unansweredSince)}</span>}
    {inbound && <span data-flag>{inbound.label} · {fmt(inbound.day)} · Check history first</span>}
    {nextContact && <span data-flag={nextContact<=today}>Check-in · {fmt(nextContact)}</span>}
    <div className="check-actions">
      <button type="button" onClick={()=>open(matter.id,'History')}>History</button>
      {!editing && history.reached!==today && <button type="button" onClick={()=>{
        pin();setSaved('');setEditing(true);
      }}>Log conversation</button>}
    </div>
    {editing && <form className="check-entry" onSubmit={async e=>{
      e.preventDefault();
      if (!valid || touchState!=='idle') return;
      if (await recordTouch(matter.id,'reached',date)) {
        setSaved('Saved to history · '+fmt(date));setDate('');setEditing(false);
      }
    }}>
      <label>Actual conversation date
        <input type="date" required autoFocus max={today} value={date} onChange={e=>setDate(e.target.value)}/>
      </label>
      <span>Confirm a completed conversation with {matter.client}. Exclude voicemails and attempts.</span>
      {date && !valid && <span role="alert">Choose a newer date through today.</span>}
      <div className="check-actions">
        <button type="submit" className="check-primary" disabled={!valid||touchState!=='idle'}>Confirm date</button>
        <button type="button" disabled={touchState==='saving'} onClick={()=>{setDate('');setEditing(false);}}>Cancel</button>
      </div>
    </form>}
    <span role="status">{saved}</span>
  </div>;
}

function Steps({file, today, open, schedule, pin}:{
  file:FileReview; today:string; open:Open; schedule:(matter:Matter)=>void; pin:()=>void;
}) {
  const {steps, row:{matter}} = file;
  const [all, setAll] = useState(false);
  return <div className="check-cell">
    <span className="check-label">Next step · owner · due</span>
    {!steps.length && <>
      <b data-flag>No open task</b>
      {matter.nextAction && <span>File note · {matter.nextAction}</span>}
      <div className="check-actions"><button type="button" className="check-primary" onClick={()=>{pin();schedule(matter);}}>Schedule next step</button></div>
    </>}
    {steps.slice(0,all ? steps.length : 1).map(({task,missing,day})=>
      <div key={task.id} className="check-step" onClickCapture={pin}>
        <b>{task.title || 'Action missing'}</b>
        <span>{task.owner?.trim() || 'Unassigned'} · {day ? fmt(day)+time(task.due) : 'Undated'}</span>
        {missing ? <span data-flag>Check {missing}</span> :
          day && day<=today && <span data-flag>{day===today ? 'Due today' : 'Past due'}</span>}
        {missing && <TaskPlanAction task={task}/>}
      </div>)}
    {steps.length>0 && <div className="check-actions">
      {steps.length>1 && <button type="button" aria-expanded={all} onClick={()=>setAll(!all)}>{all?'Show first':'Show all '+steps.length}</button>}
      <button type="button" onClick={()=>open(matter.id,'Tasks')}>Open tasks</button>
    </div>}
  </div>;
}

export function FileCheck({identities, files, today, view, change, open, schedule}:{
  identities:ReadonlyMap<string,IdentityCheck>;
  files:FileReview[]; today:string; view:CheckView; change:(view:CheckView)=>void; open:Open; schedule:(matter:Matter)=>void;
}) {
  const {touchState} = useMissionControl();
  const [pinned,setPinned] = useState('');
  const {filter,query,limit} = view;
  const reset = (values:Partial<CheckView>)=>{setPinned('');change({...view,limit:8,...values});};
  const matching = files.filter(f=>checkMatches(f,query));
  const filtered = matching.filter(f=>f.flags[filter]);
  const shown = filtered.slice(0,limit);
  const scope={all:'',shared:' with shared details',plan:' with task gaps',contact:' with contact flags',stage:' with stage flags',dates:' with date flags'}[filter];
  const previous = matching.find(f=>f.row.matter.id===pinned);
  if(previous && !shown.includes(previous)) shown.unshift(previous);
  function renderFile(file:FileReview) {
      const {matter} = file.row;
      const pin=()=>setPinned(matter.id);
      return <article className="check-file" key={matter.id} aria-label={matter.client+' · '+(matter.claimNumber || matter.title)}>
        <div className="check-cell">
          {(!view.session || view.session.paused) && !filtered.includes(file) && <span>Outside filter · <button type="button" onClick={()=>setPinned('')}>Dismiss</button></span>}
          <h4>{matter.client||'Verify client name'}</h4>
          <span>{matter.title && !matter.title.includes(matter.claimNumber || matter.id) ? matter.title+' · ' : ''}{matter.claimNumber || 'Claim unavailable'}</span>
          <b>{matter.stage||'Stage missing'}</b>
          {file.statusMissing && <span data-flag>File status missing</span>}
          {!file.flags.shared && view.session && !view.session.paused && <span>{matter.incidentDate && localDay(matter.incidentDate) ? 'Crash · '+fmt(matter.incidentDate.slice(0,10)) : 'Crash date unconfirmed'}</span>}
          {file.signal && <span data-flag>{file.signal}</span>}
          {file.identity && file.flags.shared && <CompareFiles current={file.identity} index={identities}/>}
          <div className="check-actions"><button type="button" onClick={()=>open(matter.id,'Details','matter-stage')}>Review stage</button>
            {file.statusMissing && <button type="button" onClick={()=>open(matter.id,'Details','matter-status')}>Check status</button>}
          </div>
        </div>
        <Conversation file={file} today={today} open={open} pin={pin}/>
        <Steps file={file} today={today} open={open} schedule={schedule} pin={pin}/>
        <div className="check-cell">
          <span className="check-label">Calendar review</span>
          {file.dates.map(d=><span key={d.name} data-flag={d.check}>{d.name} · {d.day?fmt(d.day):'Verify date'}</span>)}
          <div className="check-actions">
            <button type="button" onClick={()=>open(matter.id,'Details','matter-statute')}>Statute</button>
            <button type="button" onClick={()=>open(matter.id,'Dates & records')}>Dates &amp; records</button>
          </div>
        </div>
      </article>;
  }
  if(view.session && !view.session.paused) return <section className="file-check" aria-label="Open file check">
    <ReviewSession files={files} session={view.session} today={today} update={session=>change({...view,session})} render={renderFile}/>
  </section>;
  return <section className="file-check" aria-label="Open file check">
    <div className="check-heading">
      <div><h3>Check the open files</h3>
        <p>Verify stage and conversation dates. Find missing, unassigned or undated tasks.</p></div>
      <input type="search" aria-label="Find in file check" placeholder="Client, claim, task or owner" value={query}
        onChange={e=>reset({query:e.target.value})}/>
    </div>
    <div role="group" aria-label="File checks" className="check-filters">
      {checkFilters.filter(([key])=>key!=='shared'||filter===key||files.some(f=>f.flags.shared)).map(([key,label])=><button key={key} type="button" aria-pressed={filter===key}
        onClick={()=>reset({filter:key})}>{label} <b>{matching.filter(f=>f.flags[key]).length}</b></button>)}
      {view.session ? <button type="button" id="start-review" onClick={()=>change({...view,session:{...view.session!,paused:false}})}>Resume review</button>
        : filtered.length>0 && <button type="button" id="start-review" onClick={()=>{
          const label=checkFilters.find(([key])=>key===filter)![1];
          change({...view,session:startReview(filtered,query.trim()?'Filtered '+label.toLowerCase():label)});
        }}>Start review · {filtered.length} {filtered.length===1?'file':'files'}{scope}</button>}
    </div>
    <div className="check-guide">
      <span role="status">{filtered.length} of {files.length} open</span>
      {filter==='shared' ? 'Open files with the same client name or claim as another file. Compare dates before entering information.' :
        filter==='plan' ? 'Missing an open task, action, team owner or valid date.' :
        filter==='contact' ? 'No confirmed conversation, later attempt or check-in due.' :
        filter==='stage' ? 'Missing status, unknown stage or a later milestone to reconcile.' :
        filter==='dates' ? 'Missing statute, invalid entry or a recorded date within 14 days or earlier. Verify the calendar.' :
        'Counts can overlap. Check the official calendar for every deadline.'}
    </div>
    {touchState==='unconfirmed' && <p role="alert" className="brief-alert">Save unconfirmed. Reload and verify history before trying again.</p>}
    {shown.map(renderFile)}

    {!shown.length && <p className="brief-empty">No matching files. <button type="button" onClick={()=>reset({query:'',filter:'all'})}>Reset filters</button></p>}
    {limit<filtered.length && <div className="brief-foot"><button type="button" onClick={()=>change({...view,limit:limit+8})}>Show more ({filtered.length-limit})</button></div>}
  </section>;
}
