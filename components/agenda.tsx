'use client';
import { taskFileDetails, type IdentityCheck } from '@/lib/file-identity';
import { AgendaCheck } from './agenda-check';
import { useMemo,useState } from 'react';
import { useMissionControl } from '@/lib/store';
import { calendarReminder,listAgenda,type AgendaEntry } from '@/lib/agenda';
import { dayGap } from '@/lib/calendar-day';

const short=(day:string)=>new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const time=(e:AgendaEntry)=>e.time?new Date(e.time).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}):'Date only';
const ranges=['Next 14 days','Past due','All dates','Recorded dates','Internal targets'] as const;
function download(e:AgendaEntry){
 const a=document.createElement('a');
 const url=URL.createObjectURL(new Blob([calendarReminder(e,crypto.randomUUID())],{type:'text/calendar;charset=utf-8'}));
 a.href=url;a.download='Mission-Control-'+e.day+'.ics';a.click();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}

export function Agenda({today,open,add,compact=false,identities}:{identities:ReadonlyMap<string,IdentityCheck>;today:string;open:(id:string,destination?:'Tasks'|'Dates & records'|'Overview',taskId?:string,focus?:string)=>void;add:(id:string)=>void;compact?:boolean}){
 const {matters,milestones,tasks,events,taskSaves,updateTaskStatus}=useMissionControl();
 const [range,setRange]=useState<typeof ranges[number]>('Next 14 days');
 const [query,setQuery]=useState('');
 const [limit,setLimit]=useState(40);
 const [downloaded,setDownloaded]=useState('');
 const list=useMemo(()=>listAgenda(matters,milestones,tasks,events,today),[matters,milestones,tasks,events,today]);
 function enter(e:AgendaEntry) {
   if(!e.matter)return;
   if(e.taskId)open(e.matter,'Tasks',e.taskId);
   else if(e.kind==='Event')open(e.matter,'Dates & records',undefined,'case-'+e.key);
   else if(e.kind==='Recorded' && e.label==='Discovery Responses Due')open(e.matter,'Dates & records',undefined,'response-review');
   else open(e.matter,'Dates & records');
 }
 const past=list.filter(e=>e.day<today);
 const coming=list.filter(e=>e.day>=today && dayGap(today,e.day)<=14);
 const recorded=list.filter(e=>e.kind==='Recorded');
 const targets=list.filter(e=>e.kind==='Target');
 const groups=[coming,past,list,recorded,targets];
 const filtered=groups[ranges.indexOf(range)].filter(e=>[e.client,e.label,e.owner,e.day].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 if(compact){
   const next=coming.filter(e=>e.kind!=='Task' && (e.day!==today || e.kind!=='Event')).slice(0,3);
   if(!next.length)return null;
   return <section className="desk-rail" aria-label="Upcoming events and dates">
     <strong>On the calendar<small>Next 14 days</small></strong>
     {next.map(e=><button key={e.key} type="button" disabled={!e.matter} onClick={()=>enter(e)}>
       <span>{e.day===today?'Today':short(e.day).split(',').slice(0,2).join(',')} · {e.kind==='Event'?time(e):e.kind}</span>
       <b>{e.client} · {e.label}</b>
       <span className="task-file-details">{taskFileDetails(identities.get(e.matter || ''))}</span>
     </button>)}
   </section>;
 }
 return <section id="agenda-list" className="workspace-card desk-agenda" aria-label="Agenda entries" tabIndex={-1}>
   <h2 className="sr-only">Agenda entries · {range}</h2>
   <div className="desk-range">{ranges.map((name,i)=><button key={name} type="button" aria-pressed={range===name} onClick={()=>{setRange(name);setLimit(40);setQuery('');}}>{name} <b>{groups[i].length}</b></button>)}</div>
   <div className="agenda-toolbar">
     <input aria-label="Filter agenda" placeholder="Client, owner or title" type="search" value={query} onChange={e=>{setLimit(40);setQuery(e.target.value);}}/>
     <a href="#agenda-reminders">
       <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
         <path d="M18.5 10a6.5 6.5 0 1 0-13 0c0 4-1 5-2 7.5h17c-1-2.5-2-3.5-2-7.5ZM10 20a2.5 2.5 0 0 0 4 0M12 2v1.5"/>
       </svg>
       Reminders
     </a>
     <AgendaCheck today={today} entries={list}/>
   </div>
   <p className="agenda-guidance">Verify dates and targets on the official calendar.</p>
   <div role="status">
     <a className="agenda-snapshot-jump" href="#agenda-reminders">Saved calendar snapshot needs review. <strong>Check dates</strong></a>
   </div>
   <div aria-live="polite">{downloaded&&<p className="desk-success">{downloaded}</p>}</div>
   {!filtered.length&&<p className="desk-sub">No matching entries. Check your calendar independently.</p>}
   {filtered.slice(0,limit).map((e,i)=>{
     const d=dayGap(today,e.day);
     const id=e.taskId;
     const details=taskFileDetails(identities.get(e.matter || ''));
     const contextId=details ? 'agenda-file-'+i : undefined;
     return <div key={e.key}>
       {e.day!==filtered[i-1]?.day && <h3 className="desk-date" data-risk={d<0}>{short(e.day)} {d<0?' · '+(-d)+'d past':d===0?' · Today':d===1?' · Tomorrow':''}</h3>}
       <div className="desk-meeting" data-entry={e.key} data-day={e.day}>
         <span>{time(e)}<small>{e.kind==='Target'?'Internal target':e.kind}</small></span>
         <button type="button" disabled={!e.matter} onClick={()=>enter(e)}><b>{e.label}</b><small id={contextId}>{e.client}{e.owner?' · '+e.owner:''}
           {details && <span className="task-file-details">{details}</span>}</small></button>
         <div>
          {e.kind!=='Target' && d>=0&&<button type="button" aria-describedby={contextId} onClick={()=>{download(e);setDownloaded('Calendar file created for '+short(e.day)+'. Import it and verify the alert in your calendar.');}}>Save .ics</button>}
          {e.matter&&<button type="button" aria-describedby={contextId} onClick={()=>add(e.matter!)}>Follow up</button>}
          {id && <button type="button" aria-label={'Mark done · '+e.label} aria-describedby={contextId} disabled={!taskSaves.ready||taskSaves.busy||taskSaves.recovery.length>=32||taskSaves.recovery.some(r=>r.id===id)} onClick={()=>void updateTaskStatus(id,'done')}>Done</button>}
         </div>
       </div>
     </div>;
   })}
   {filtered.length>limit&&<button type="button" className="desk-more" onClick={()=>setLimit(limit+40)}>Show more · {filtered.length-limit} left</button>}
 </section>;
}
