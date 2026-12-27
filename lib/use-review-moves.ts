'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { applyReviewChange, samePair, type ReviewPair, type ShiftPlan, type ShiftResult } from './review-shift';
import { reviewStorage } from './review-db';
import { supabase } from './supabase';

type Marker = {matterId:string;taskId:string};
type Notice = Marker & {state:ShiftResult['state']|'checking'|'interrupted'};
const id = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const marker = (pair:ReviewPair)=>({matterId:pair.task.matterId,taskId:pair.task.id});

// Journal identifiers only. If the tab is reloaded between writes, a banner
// survives and requires a fresh read and a deliberate check of both dates.
export function useReviewMoves(attorney:boolean, accept:(pair:ReviewPair)=>void,canMove:(task:ReviewPair['task'])=>boolean) {
  const [available,setAvailable] = useState(false);
  const [notice,setNotice] = useState<Notice>();
  const [busy,setBusy] = useState(false);
  const key = useRef('');
  const pending = useRef<Marker>();
  const lock = useRef(false);

  useEffect(()=>{
    if(!attorney) return;
    let live=true;
    async function init() {
      try {
        const session=await supabase.auth.getSession();
        const viewer=session.data.session?.user.id;
        if (!live || session.error || !viewer) return;
        const name='gamesq.review-date.v1:'+viewer;
        const journal=sessionStorage.getItem(name);
        if (journal) {
          const value=JSON.parse(journal);
          if(!id.test(value?.matterId)||!id.test(value?.taskId))return;
          pending.current={matterId:value.matterId,taskId:value.taskId};
          setNotice({...pending.current,state:'interrupted'});
        }
        key.current=name;
        setAvailable(true);
      } catch { /* A date pair must never be changed without a recovery marker. */ }
    }
    void init();
    return ()=>{live=false;key.current='';};
  },[attorney]);

  useEffect(()=>{
    if (!busy) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=true;};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[busy]);

  const clear=useCallback(()=>{
    if (!key.current) return false;
    try {
      sessionStorage.removeItem(key.current);
      pending.current=undefined;
      setNotice(undefined);
      return true;
    } catch { return false; }
  },[]);

  const move=useCallback(async (plan:ShiftPlan)=>{
    if (!attorney||!key.current||lock.current||pending.current||!canMove(plan.before.task)) return false;
    const ids=marker(plan.before);
    lock.current=true;
    setBusy(true);
    try {
      const text=JSON.stringify(ids);
      sessionStorage.setItem(key.current,text);
      if (sessionStorage.getItem(key.current)!==text) throw new Error('Recovery unavailable');
      pending.current=ids;
      setNotice({...ids,state:'checking'});
      const result=await applyReviewChange(reviewStorage,plan);
      if (result.actual) accept(result.actual);
      if(result.state==='verified' && clear())return true;
      setNotice({...ids,state:result.state==='verified'?'unknown':result.state});
    } catch {
      pending.current=ids;
      setNotice({...ids,state:'unknown'});
    } finally {lock.current=false;setBusy(false);}
    return false;
  },[attorney,accept,clear,canMove]);

  const verify=useCallback(async (displayed?:ReviewPair)=>{
    const ids=pending.current;
    if(!attorney||!ids||!key.current||lock.current)return;
    lock.current=true;setBusy(true);
    try {
      const current=await reviewStorage.read(ids.matterId,ids.taskId);
      accept(current);
      if (displayed && samePair(displayed,current) && clear()) return;
      setNotice({...ids,state:'stale'});
    } catch {
      setNotice({...ids,state:'unknown'});
    } finally {lock.current=false;setBusy(false);}
  },[attorney,accept,clear]);
  return {available,notice,busy,move,verify,blocked:(taskId:string)=>pending.current?.taskId===taskId};
}
