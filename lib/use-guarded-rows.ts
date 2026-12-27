'use client';

import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { RowWrites } from './row-writes';

// Capture the state version *before* starting a read. A late response must
// never roll back an edit or insert made after the read started.
export function useGuardedRows<T>(initial:T) {
  const [rows,replace]=useState<T>(initial);
  const generation=useRef(0);
  const set=useCallback((next:SetStateAction<T>)=>{
    generation.current++;
    replace(next);
  },[]);
  const capture=useCallback(()=>{
    const previous=generation.current;
    return (fresh:T)=>{
      if(previous!==generation.current)return false;
      set(fresh);
      return true;
    };
  },[set]);
  return [rows,set,capture] as const;
}

export function useAutosave<T>(persist:(id:string,patch:Partial<T>)=>Promise<void>) {
  const current=useRef<RowWrites<T>>();
  const [state,setState]=useState<{pending:string[];failed:string[]}>({pending:[],failed:[]});
  useEffect(()=>{
    const queue=new RowWrites<T>(persist,(pending,failed)=>setState({pending,failed}));
    current.current=queue;
    return ()=>{queue.invalidate();current.current=undefined;};
  },[persist]);
  // Protect a refresh even when an already pending write succeeds before
  // the refresh returns. Its initial read can still have the old value.
  const busy=useCallback((id?:string)=>!!current.current?.pending(id),[]);
  const save=useCallback((id:string,patch:Partial<T>)=>current.current?.save(id,patch),[]);
  const retry=useCallback((id:string)=>current.current?.retry(id),[]);
  return {state,save,retry,busy};
}

export function useLeaveWarning(enabled:boolean) {
  useEffect(()=>{
    if(!enabled)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true;};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[enabled]);
}
