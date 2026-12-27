'use client';

import {useEffect,useRef,useState} from 'react';
import {useMissionControl} from '@/lib/store';
import {useLeaveWarning} from '@/lib/use-guarded-rows';

// Hold a stable ID for inserts until confirmed or explicitly discarded.
// Discarding while a response is in flight must not clear the next form.
export function useEntrySave() {
  const attempt=useRef<{id:string;busy:boolean}>();
  const [phase,setPhase]=useState<'idle'|'saving'|'failed'>('idle');
  useLeaveWarning(phase!=='idle');
  function reset(){
    attempt.current=undefined;
    setPhase('idle');
  }
  async function submit(send:(id:string)=>Promise<boolean>,clear:()=>void){
    if(attempt.current?.busy)return;
    const current=attempt.current??{id:crypto.randomUUID(),busy:false};
    current.busy=true;
    attempt.current=current;
    setPhase('saving');
    let ok=false;
    try { ok=await send(current.id); }
    catch { /* Keep the original form for an explicit retry. */ }
    if(attempt.current!==current)return;
    current.busy=false;
    if(ok){reset();clear();}
    else setPhase('failed');
  }
  return {submit,reset,busy:phase==='saving',failed:phase==='failed',locked:phase!=='idle'};
}

export const amountHelp='Enter a dollar amount like 1,250.50, or leave it blank. Use 0 for a confirmed zero.';

export function EntryWarning({entry,clear}:{entry:ReturnType<typeof useEntrySave>;clear:()=>void}){
  if(!entry.failed)return null;
  return <div role="alert" className="entry-warning">
    <p>Save unconfirmed. This draft stays in this tab. Retry the same entry or check the file before clearing.</p>
    <button type="button" onClick={()=>{entry.reset();clear();}}>Clear draft</button>
  </div>;
}

export function SaveGuard() {
  const {matters,failedMatters,failedMilestones,retrySave,pendingWrites,confirmedEdit,refreshIssue,retryRefresh}=useMissionControl();
  const [reading,setReading]=useState(false);
  const failures=[...failedMatters.map(id=>({id,kind:'matter' as const})),
    ...failedMilestones.map(id=>({id,kind:'milestone' as const}))];
  if(!failures.length&&!refreshIssue) return pendingWrites
    ? <div className="write-indicator" role="status">Saving changes…</div>
    : confirmedEdit?<div className="write-indicator saved" role="status">{confirmedEdit}</div>:null;
  return <aside className="write-recovery" aria-label="Unconfirmed changes">
    <div role="alert">
      {refreshIssue&&<p>Refresh failed. These records may be out of date. Keep this tab open and verify deadlines directly.</p>}
      {failures.length>0&&<p>Save unconfirmed. Your edits are in this tab. Retry before relying on the changes or signing out.</p>}
    </div>
    {refreshIssue&&<button type="button" disabled={reading} onClick={async()=>{
      setReading(true);try{await retryRefresh();}finally{setReading(false);}
    }}>{reading?'Checking…':'Retry refresh'}</button>}
    {failures.map(({id,kind})=><div key={id+kind}>
      <strong>{matters.find(m=>m.id===id)?.client||'File unavailable'}</strong>
      <button type="button" onClick={()=>retrySave(id,kind)}>Retry {kind} save</button>
    </div>)}
  </aside>;
}

export function CompletionReceipt({fileDetails,due}:{fileDetails:string;due:string}) {
  const {lastCompletion,dismissCompletion,undoCompletion,taskSaves,matters,reviewMoves,tasks}=useMissionControl();
  useEffect(()=>{
    if(!lastCompletion)return;
    const timer=window.setTimeout(dismissCompletion,30000);
    return ()=>window.clearTimeout(timer);
  },[lastCompletion,dismissCompletion]);
  if(!lastCompletion)return null;
  const {task}=lastCompletion;
  const row=tasks.find(row=>row.id===task.id&&row.status==='done'&&row.matterId===task.matterId);
  const matter=matters.find(m=>m.id===task.matterId);
  if(!row||!matter)return null;
  const blocked=!taskSaves.ready||taskSaves.busy||reviewMoves.blocked(task.id)||
    taskSaves.recovery.length>=32||taskSaves.recovery.some(r=>r.id===task.id);
  return <div className="task-receipt" role="status" aria-label="Task completed">
    <div>
      <span>Task save verified.</span>
      <strong>{task.title}</strong>
      <p>{task.owner} · {due==='No due date'?due:'Due '+due}</p>
      <p>{matter.client}{fileDetails && ' · '+fileDetails} · Marked done. Other work is unchanged.</p>
    </div>
    <button type="button" aria-label="Undo task completion" disabled={blocked} onClick={()=>void undoCompletion()}>Undo</button>
    <button type="button" aria-label="Dismiss task confirmation" onClick={dismissCompletion}>×</button>
  </div>;
}
