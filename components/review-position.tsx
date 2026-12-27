'use client';

import { useEffect, useState } from 'react';
import type { CheckSession } from '@/lib/file-review';
import type { FileReview } from '@/lib/file-check';
import { restoreReviewBookmark } from '@/lib/review-bookmark';
import { clearReviewBookmark, readReviewBookmark, storeReviewBookmark } from '@/lib/bookmark-storage';
import type { CheckView } from './file-check';
import { useAttorneyId } from './auth-gate';

// Restore only against the workspace the signed-in attorney has already loaded.
// Always offer Resume, never take over the screen or reopen a file automatically.
export function useRestoreReview(view:CheckView,change:(v:CheckView)=>void,files:FileReview[],today:string) {
  const viewer=useAttorneyId();
  useEffect(()=>{
    if(!viewer || view.session) return;
    const raw=readReviewBookmark();
    if(!raw) return;
    let current=true;
    void restoreReviewBookmark(raw,files,viewer,today).then(session=>{
      if(!current || raw!==readReviewBookmark()) return;
      if(session) change({...view, session:{...session,bookmarkDay:today}});
      else clearReviewBookmark();
    });
    return ()=>{current=false;};
  },[viewer,today,files,view,change]);
}

type Props={session:CheckSession; today:string; update:(v:CheckSession)=>void};
export function ReviewPosition({session,today,update}:Props) {
  const viewer=useAttorneyId();
  const [message,setMessage]=useState('');
  const enabled=!!viewer && session.bookmarkDay===today;
  useEffect(()=>{
    if(!enabled) return;
    let current=true;
    setMessage('Saving place…');
    void storeReviewBookmark(session,viewer,today).then(ok=>{
      if(current) setMessage(ok?'Saved for today in this tab.':'Could not save your place. Keep this tab open without reloading.');
    });
    return ()=>{current=false;};
  },[viewer,session,today,enabled]);
  if(!viewer) return null;
  return <div className="review-position">
    <label>
      <input type="checkbox" checked={enabled} onChange={event=>{
        const on=event.target.checked;
        if(!on && !clearReviewBookmark()) setMessage('Could not clear saved progress. Close this tab when finished.');
        else setMessage('');
        update({...session,bookmarkDay:on?today:undefined});
      }}/>
      Keep my place on reload
    </label>
    <span role="status">{message || 'Optional for today in this tab. No names or case details saved.'}</span>
  </div>;
}
