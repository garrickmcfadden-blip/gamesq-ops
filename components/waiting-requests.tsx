'use client';

import type { Ref } from 'react';
import { localDay } from '@/lib/calendar-day';
import { readRequestDate, requestAgeLabel, setRequestDate } from '@/lib/request-age';
import type { WaitingItem } from '@/lib/types';

export function RequestDate({ age, today, change, dateRef }: {
  age:string; today:string; change:(value:string)=>void; dateRef:Ref<HTMLInputElement>;
}) {
  const { day, previous } = readRequestDate(age);
  return <div className="request-day">
    <label>Requested on
      <input ref={dateRef} type="date" min="0001-01-01" max={today} value={day} aria-invalid={day>today || undefined}
        aria-describedby="request-day-hint" onChange={event=>{
          const input = event.currentTarget;
          if (input.validity.badInput || input.validity.rangeUnderflow || (input.value && localDay(input.value)!==input.value)) return;
          change(setRequestDate(age,input.value));
        }}/>
    </label>
    <small id="request-day-hint">Use the date this request was sent. Leave blank if unknown.</small>
    {day>today && <small role="alert">Choose today or an earlier date.</small>}
    {previous.trim() && <small>Recorded label “{previous}” stays on file.</small>}
  </div>;
}

export function WaitingQueue({ over, unknown, today, openRequest, client }: {
  over: WaitingItem[];
  unknown: WaitingItem[];
  today: string;
  openRequest: (id:string, waitingId:string)=>void;
  client: (id:string)=>string;
}) {
  const itemRow = (item:WaitingItem)=><button type="button" key={item.id}
    onClick={()=>openRequest(item.matterId,item.id)}>
    <span><b>{item.subject}</b> · {client(item.matterId)}</span>
    <span>{item.waitingOn || 'Recipient missing'} · {item.next || 'Set a follow-up step'}</span>
    <strong>{requestAgeLabel(item.age,today)}</strong>
  </button>;
  return <div className="request-queue">
    {over.map(itemRow)}
    {!over.length && <p>No dated request is more than seven days old.</p>}
    {unknown.length>0 && <details>
      <summary>Check request dates · {unknown.length}</summary>
      <p>Recorded age labels do not update. Verify the date for each request.</p>
      {unknown.map(itemRow)}
    </details>}
  </div>;
}
