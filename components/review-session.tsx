'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FileReview } from '@/lib/file-check';
import { advanceReview, changedAreas, checkProgress, reviewEntries, type CheckSession } from '@/lib/file-review';
import { readFileReview } from '@/lib/read-file-review';
import { useMissionControl } from '@/lib/store';
import { useAttorneyView } from './auth-gate';
import { ReviewPosition } from './review-position';
import { clearReviewBookmark } from '@/lib/bookmark-storage';

type Props = {
  session:CheckSession;
  files:FileReview[];
  today:string;
  update:(session?:CheckSession)=>void;
  render:(file:FileReview)=>ReactNode;
};

const labels={changed:'Changed',unavailable:'No longer open here',reviewed:'Checked',deferred:'Set aside',remaining:'To check'};

export function ReviewSession({session,files,today,update,render}:Props) {
  const attorney=useAttorneyView();
  const target=useRef<HTMLElement>(null);
  const [confirmEnd,setConfirmEnd]=useState(false);
  const [busy,setBusy]=useState(false);
  const [issue,setIssue]=useState('');
  const [uncleared,setUncleared]=useState(false);
  const [note,setNote]=useState('');
  const [inspect,setInspect]=useState(false);
  const [limit,setLimit]=useState(12);
  const {pendingWrites,taskSaves,touchState,refreshIssue,reviewMoves,saveStatus}=useMissionControl();
  const entries=reviewEntries(session,files);
  const active=entries.find(e=>e.id===session.current);
  const file=active?.file;
  const {facts,missing}=file ? checkProgress(file) : {facts:undefined,missing:[]};
  const checked=entries.filter(e=>e.state==='reviewed').length;
  const held=entries.filter(e=>e.state==='deferred').length;
  const changed=entries.filter(e=>e.state==='changed').length;
  const remaining=entries.filter(e=>e.state==='remaining').length;
  const absent=entries.length-checked-held-changed-remaining;
  const results=entries.filter(e=>inspect || e.state!=='reviewed');
  const blocked=refreshIssue || pendingWrites || !taskSaves.ready || taskSaves.busy ||
    !!taskSaves.recovery.length || !!reviewMoves.notice || reviewMoves.busy || touchState!=='idle' || saveStatus.type==='saving';
  const guard=useRef<{version:number;read?:AbortController}>({version:0});
  const currentFile=session.current;
  const fingerprint=JSON.stringify(facts);

  // Never count a read made before a local edit, new selection, sign-out or navigation.
  useEffect(()=>{
    const reads=guard.current;
    reads.version++;
    setBusy(false);
    setIssue('');
    return ()=>{reads.version++;reads.read?.abort();};
  },[currentFile,fingerprint,blocked,attorney,today,session.bookmarkDay]);
  useEffect(()=>{
    const el=target.current;
    el?.focus({preventScroll:true});
    el?.scrollIntoView({block:'start'});
  },[currentFile]);
  if (!attorney) return null;

  function editing() {
    if (!target.current?.querySelector('.check-entry')) return false;
    setIssue('Finish or cancel the conversation entry first.');
    return true;
  }
  function advance(verified:boolean) {
    if (!active) return;
    const result=advanceReview(session,files,verified?facts:undefined);
    setNote(file ? file.row.matter.client+(verified?' · Saved data matched':' · Set aside') : 'File is no longer available in this list.');
    setInspect(false);setLimit(12);setConfirmEnd(false);
    update(result);
  }
  async function check() {
    if (busy || !facts || !file || blocked || editing()) return;
    const token=++guard.current.version;
    const read=guard.current.read=new AbortController();
    const timeout=window.setTimeout(()=>read.abort(),15000);
    setBusy(true);setIssue('');setNote('');
    try {
      const saved=await readFileReview(file.row.matter.id,today,read.signal);
      if (read.signal.aborted) throw Error('Check stopped');
      if (token!==guard.current.version) return;
      const differences=changedAreas(facts,saved);
      if (differences.length) {
        const actionsOnly=differences.length===1 && differences[0]==='Tasks or next step';
        setIssue('Saved data differs. Check '+differences.join(', ').toLowerCase()+'. '+
          (actionsOnly?'Use Refresh tasks above. If the difference remains, set this file aside and verify the file after reloading.':
            'Set this file aside. Save any drafts before reloading to verify the latest entries.'));
        return;
      }
      advance(true);
    } catch {
      if (token===guard.current.version) setIssue('Saved data could not be checked. This file is still open for review. Retry or set it aside.');
    } finally {
      window.clearTimeout(timeout);
      if (token===guard.current.version) {
        guard.current.read=undefined;
        setBusy(false);
      }
    }
  }
  function stopCheck() {
    guard.current.version++;
    guard.current.read?.abort();
    setBusy(false);
    setIssue('Check canceled. This file is still open for review.');
  }
  function finish() {
    if (session.bookmarkDay && !clearReviewBookmark() && !uncleared) {
      setUncleared(true);
      return;
    }
    update();
    requestAnimationFrame(()=>document.getElementById('start-review')?.focus());
  }
  return <section className="review-work" aria-label="Review session" id="review-work" ref={target} tabIndex={-1}
    onClickCapture={()=>{if(issue.startsWith('Finish or cancel'))setIssue('');}}>
    <header>
      <div>
        <p className="review-tag">{session.label} · {entries.length} {entries.length===1?'file':'files'}</p>
        <h3>{active ? 'File '+(entries.indexOf(active)+1)+' of '+entries.length : 'Review summary'}</h3>
      </div>
      <div className="review-nav">
        {active && <button type="button" disabled={busy} onClick={()=>{if(!editing())update({...session,current:undefined});}}>Summary</button>}
        <button type="button" disabled={busy} onClick={()=>{if(!editing())update({...session,paused:true});}}>Back to list</button>
      </div>
    </header>
    <div className="review-meter">
      <div aria-hidden="true">
        <span style={{width:(100*checked/entries.length)+'%'}}/>
        <span style={{width:(100*held/entries.length)+'%'}}/>
      </div>
      <div className="review-counts" aria-live="polite">
        <b>{checked} checked</b><span>{held} set aside</span><span>{remaining} to check</span>
        {changed>0 && <span>{changed} changed</span>}
        {absent>0 && <span>{absent} unavailable</span>}
      </div>
    </div>
    <p className="review-note" role="status">{note}</p>
    {touchState==='unconfirmed' && <p role="alert" className="review-caution">Save unconfirmed. Reload and verify history before trying again.</p>}
    {active ? <>
      {file ? <>
        {active.state==='changed' && <p className="review-caution">This file changed since the last check. Review it again.</p>}
        {active.state==='reviewed' && <p className="review-note">Previously checked in this tab.</p>}
        <fieldset disabled={busy} className="review-body">
          <legend className="sr-only">Review {file.row.matter.client}</legend>
          {render(file)}
        </fieldset>
      </> : <p className="review-caution">This file is no longer available in the open list. Verify its status separately.</p>}
      <div className="review-decision">
        <div>
          {issue ? <p role="alert" className="review-problem">{issue}</p> : file && <p>{missing.length > 0 ? <><strong>Still needed</strong> · {missing.join(', ')}. Verify the source or set this file aside.</>
            : blocked ? 'Check pending changes and save status above before continuing.'
            : 'Verify the stage, conversation and assigned task against your sources.'}</p>}
          {!issue && <p className="review-tip">Check deadlines separately on the firm calendar.</p>}
        </div>
        <div className="review-nav">
          {busy ? <button type="button" onClick={stopCheck}>Cancel check</button> :
            <button type="button" onClick={()=>{if(!editing())advance(false);}}>{file?'Set aside':'Continue'}</button>}
          {file && <button type="button" className="review-primary" disabled={!facts || busy || blocked} onClick={()=>void check()}>
            {busy?'Checking saved data…':'Check saved data & next'}
          </button>}
        </div>
      </div>
    </> : <>
      <div className="review-wrap">
        <p>Checked files matched saved entries at the time of review. Verify the source documents and calendar separately.</p>
        <p className="review-tip">This list covers the files selected at the start. Only case edits are shared.</p>
        <div className="review-nav">
          {checked>0 && <button type="button" aria-pressed={inspect} onClick={()=>{setInspect(!inspect);setLimit(12);}}>{inspect?'Hide checked':'Show checked'}</button>}
          {!confirmEnd && <button type="button" onClick={()=>setConfirmEnd(true)}>End review</button>}
        </div>
        {confirmEnd && <div className="review-caution">
          <p>Clear review progress for this list? Saved case edits stay in place.</p>
          <div className="review-nav">
            <button type="button" onClick={()=>setConfirmEnd(false)}>Keep reviewing</button>
            <button type="button" onClick={finish}>{uncleared?'End anyway':'Clear progress'}</button>
            {uncleared && <p role="alert">Browser storage unavailable. Close this tab to clear any remaining bookmark.</p>}
          </div>
        </div>}
        {!results.length && <p>Every file in this list was checked.</p>}
        {results.slice(0,limit).map(({id,file:entry,state})=>entry
          ? <button key={id} type="button" className="review-reopen" onClick={()=>{
            const reviewed=new Map(session.reviewed);
            if(state==='reviewed') reviewed.delete(id);
            setConfirmEnd(false);setNote('');update({...session,current:id,reviewed});
          }}>
            <span><b>{entry.row.matter.client}</b><span>{entry.row.matter.claimNumber||entry.row.matter.title}</span>
              {!!entry.identity?.overlap && <span>{entry.identity.day || 'Date unknown'} · File {entry.identity.fileRef}</span>}</span>
            <span>{checkProgress(entry).missing.join(', ') || (state==='deferred' ? 'Review again' : entry.row.matter.stage)}</span>
            <b>{state==='reviewed'?'Recheck':labels[state]} <span aria-hidden="true">›</span></b>
          </button>
          : <p key={id}>{labels.unavailable}</p>)}
        {limit<results.length&&<button type="button" onClick={()=>setLimit(n=>n+12)}>Show more ({results.length-limit})</button>}
      </div>
    </>}
    <ReviewPosition session={session} update={update} today={today}/>
  </section>;
}
