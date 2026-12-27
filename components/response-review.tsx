'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAttorneyView } from './auth-gate';
import { ReviewReminder, ReviewReminders } from './review-reminders';
import { localDay } from '@/lib/calendar-day';
import { isOpenMatter } from '@/lib/open-matter';
import { useMissionControl } from '@/lib/store';
import { planReview, reviewInterval, samePair, type ReviewPair } from '@/lib/review-shift';
import type { Matter, Task } from '@/lib/types';

function dayLabel(value:string) {
  return new Date(value.slice(0,10)+'T12:00:00Z').toLocaleDateString('en-US',
    {timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
}
function instantLabel(value:string) {
  return new Date(value).toLocaleString('en-US',
    {month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
}

export function ReviewLayer({children}:{children:React.ReactNode}) {
  const {reviewMoves:{notice}}=useMissionControl();
  const pending=useMemo(()=>notice?[notice.taskId]:[],[notice]);
  return <ReviewReminders pendingTaskIds={pending}>{children}</ReviewReminders>;
}

const messages = {
  checking:'Updating the response and review. Keep this tab open.',
  partial:'The response changed. The review is still on its previous date. Verify both dates.',
  unknown:'Date change unconfirmed. Check the official calendar and read both saved dates again.',
  stale:'Check the saved dates and task against your instructions before continuing.',
  interrupted:'A date change was interrupted. Verify both saved dates before relying on them.',
  unchanged:'Neither date moved. Confirm the current dates before trying again.',
  verified:'The saved dates require a final check.',
};

export function ReviewNotice() {
  const {reviewMoves,matters,milestones,tasks}=useMissionControl();
  const notice=reviewMoves.notice;
  if (!notice) return null;
  const matter=matters.find(m=>m.id===notice.matterId);
  const task=tasks.find(t=>t.id===notice.taskId&&t.matterId===notice.matterId);
  const response=milestones.find(m=>m.matterId===notice.matterId)?.discoveryResponsesDueAt;
  const check={task,response};
  const canVerify=notice.state!=='unknown' && notice.state!=='interrupted' && task && response;
  return <section aria-label="Verify date change" className="response-notice" role="alert">
    <strong>{matter?.client || 'Date change'} · {messages[notice.state]}</strong>
    {!reviewMoves.busy && <>
      {check.response && <p>Response on screen · {dayLabel(check.response)}</p>}
      {task && <p>{task.title} · {instantLabel(task.due)} · {task.owner} · {task.status}</p>}
      <button type="button" onClick={()=>void reviewMoves.verify()}>Read both dates again</button>
      {canVerify && <button type="button" onClick={()=>void reviewMoves.verify({task,response})}>I checked both dates</button>}
    </>}
  </section>;
}

function MoveDialog({before,client,close,saved}:{
  before: ReviewPair;client:string;close:()=>void;saved:(after:ReviewPair)=>void;
}) {
  const modal=useRef<HTMLDialogElement>(null);
  const {reviewMoves,taskSaves,milestones,tasks,pendingWrites,refreshIssue}=useMissionControl();
  const [day,setDay]=useState('');
  const [agreed,setAgreed]=useState(false);
  const plan=planReview(before,day);
  const task=tasks.find(t=>t.id===before.task.id);
  const response=milestones.find(m=>m.matterId===before.task.matterId)?.discoveryResponsesDueAt;
  const changed=!response || !task || !samePair(before,{task,response});
  const disabled=pendingWrites || refreshIssue || changed || !reviewMoves.available || !!reviewMoves.notice ||
    !taskSaves.ready || taskSaves.busy || taskSaves.recovery.some(r=>r.id===before.task.id);

  useEffect(()=>{
    const el=modal.current!;
    el.showModal();
    return ()=>{ if(el.open)el.close(); };
  },[]);

  async function save() {
    if (!plan || !agreed || disabled) return;
    if (await reviewMoves.move(plan)) saved(plan.after);
    else close();
  }

  return <dialog ref={modal} className="date-preview" aria-label="Move response and review"
    onCancel={e=>{e.preventDefault();if(!reviewMoves.busy)close();}}>
    <h3>Move response and review</h3>
    <p>{client} · {before.task.title} · {before.task.owner}</p>
    <label>New response date<input type="date" value={day} disabled={reviewMoves.busy}
      onChange={e=>{setDay(e.target.value);setAgreed(false);}}/></label>
    {(pendingWrites||refreshIssue)&&<p role="alert">Verify the outstanding edits or refresh before moving dates.</p>}
    {changed && <p role="alert">The file changed. Close this preview and check the current dates.</p>}
    {!!day && !plan && <p role="alert">Choose a different valid date that keeps a single local review time.</p>}
    {plan && <div className="date-pair">
      <div><span>Response due</span><s>{dayLabel(before.response)}</s><strong>{dayLabel(day)}</strong></div>
      <div><span>Review · {plan.days} calendar {plan.days===1?'day':'days'} before</span>
        <s>{instantLabel(before.task.due)}</s>
        <strong><time dateTime={plan.after.task.due}>{instantLabel(plan.after.task.due)}</time></strong>
      </div>
    </div>}
    {plan && localDay(plan.after.task.due)! <= localDay(new Date())! && <p role="alert">The proposed review is today or in the past.</p>}
    <p>Only these two entries will change. Other tasks, events and previously downloaded calendars stay as they are. Verify any weekend or holiday yourself.</p>
    <p>The response saves first, then the task. A failed check will flag the file for review.</p>
    <label className="date-verify"><input type="checkbox" checked={agreed} disabled={!plan||disabled}
      onChange={e=>setAgreed(e.target.checked)}/>I verified the date and this review interval against the official calendar.</label>
    <footer>
      <button type="button" disabled={reviewMoves.busy} onClick={close}>Cancel</button>
      <button type="button" disabled={!plan||!agreed||disabled} onClick={()=>void save()}>
        {reviewMoves.busy?'Checking…':'Save both dates'}</button>
    </footer>
  </dialog>;
}

function TaskChoice({task,response,select}:{task:Task;response:string;select:()=>void}) {
  const {reviewMoves,taskSaves}=useMissionControl();
  const days=reviewInterval({task,response});
  return <article data-review-task={task.id}>
    <div className="response-task">
      <div><strong>{task.title}</strong><p><time dateTime={task.due}>{instantLabel(task.due)}</time> · {task.owner}</p>
        <p>{days} calendar {days===1?'day':'days'} before response</p></div>
      <button type="button" disabled={!reviewMoves.available||!!reviewMoves.notice||!taskSaves.ready||taskSaves.busy||
        taskSaves.recovery.some(r=>r.id===task.id)}
        onClick={select}>Move dates together</button>
    </div>
    <ReviewReminder task={task}/>
  </article>;
}

export function ResponseReview({matter,response}:{matter:Matter;response?:string}) {
  const attorney=useAttorneyView();
  const {tasks,events,reviewMoves}=useMissionControl();
  const [selected,setSelected]=useState<ReviewPair>();
  const [saved,setSaved]=useState<ReviewPair>();
  const trigger=useRef<HTMLButtonElement|null>(null);
  const box=useRef<HTMLElement>(null);
  const [expanded,setExpanded]=useState(false);
  const reviews=useMemo(()=>response ? tasks.filter(t=>t.matterId===matter.id && reviewInterval({task:t,response}))
    .sort((a,b)=>Date.parse(a.due)-Date.parse(b.due)) : [],[tasks,matter.id,response]);
  if (!attorney || !response || !isOpenMatter(matter) || !reviews.length) return null;
  const others=events.filter(e=>e.matterId===matter.id && e.startsAt && localDay(e.startsAt))
    .sort((a,b)=>a.startsAt!.localeCompare(b.startsAt!));
  function close(){
    setSelected(undefined);
    requestAnimationFrame(()=>{if(trigger.current?.isConnected)trigger.current.focus();else box.current?.focus();});
  }
  const success=saved && saved.response===response && reviews.some(t=>t.id===saved.task.id&&samePair(saved,{task:t,response}));
  return <section ref={box} className="response-review" tabIndex={-1} id="response-review" aria-label="Response and review">
    <header><h3>Discovery responses due</h3><time dateTime={response.slice(0,10)}>{dayLabel(response)}</time></header>
    <p>Open tasks before this recorded date. Select only the review that should move with it. Verify these intervals separately from court rules.</p>
    {success && <p className="review-saved" role="status">Both dates verified. Review now {instantLabel(saved.task.due)}. Check your external calendar.</p>}
    {!reviewMoves.available && <p>Paired changes need tab storage for recovery. Verify the dates separately.</p>}
    {(expanded?reviews:reviews.slice(0,3)).map(task=>
      <TaskChoice key={task.id} task={task} response={response} select={()=>{
        trigger.current=document.activeElement as HTMLButtonElement;
        setSaved(undefined);setSelected({task,response});
      }}/>)}
    {reviews.length>3 && <button type="button" onClick={()=>setExpanded(!expanded)}>{expanded?'Show fewer tasks':'All '+reviews.length+' earlier tasks'}</button>}
    {others.length>0 && <section className="unaffected-events"><h4>Separate events · unchanged</h4>
      {others.map(e=><p key={e.id}>{e.title} · <time dateTime={e.startsAt}>
        {e.startsAt?.length===10?dayLabel(e.startsAt):instantLabel(e.startsAt!)}</time></p>)}
    </section>}
    {selected && <MoveDialog before={selected} client={matter.client} close={close} saved={value=>{setSaved(value);close();}}/>}
  </section>;
}
