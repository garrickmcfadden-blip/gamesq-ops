'use client';
import { AgendaCheck } from './agenda-check';
import { CalendarPack } from './calendar-pack';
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

export function Agenda({today,open,add,compact=false}:{today:string;open:(id:string)=>void;add:(id:string)=>void;compact?:boolean}){
 const {matters,milestones,tasks,events,taskSaves,updateTaskStatus}=useMissionControl();
 const [range,setRange]=useState<typeof ranges[number]>('Next 14 days');
 const [query,setQuery]=useState('');
 const [limit,setLimit]=useState(40);
 const [downloaded,setDownloaded]=useState('');
 const list=useMemo(()=>listAgenda(matters,milestones,tasks,events,today),[matters,milestones,tasks,events,today]);
 const past=list.filter(e=>e.day<today);
 const coming=list.filter(e=>e.day>=today && dayGap(today,e.day)<=14);
 const recorded=list.filter(e=>e.kind==='Recorded');
 const targets=list.filter(e=>e.kind==='Target');
 const groups=[coming,past,list,recorded,targets];
 const filtered=groups[ranges.indexOf(range)].filter(e=>[e.client,e.label,e.owner,e.day].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 if(compact){
   const next=coming.filter(e=>e.kind!=='Task').slice(0,3);
   if(!next.length)return null;
   return <section className="desk-rail" aria-label="Upcoming events and dates">
     <strong>On the calendar<small>Next 14 days</small></strong>
     {next.map(e=><button key={e.key} type="button" disabled={!e.matter} onClick={()=>e.matter&&open(e.matter)}>
       <span>{e.day===today?'Today':short(e.day).split(',').slice(0,2).join(',')} · {e.kind==='Event'?time(e):e.kind}</span>
       <b>{e.client} · {e.label}</b>
     </button>)}
   </section>;
 }
 return <section className="workspace-card desk-agenda">
   <div className="desk-range">{ranges.map((name,i)=><button key={name} type="button" aria-pressed={range===name} onClick={()=>{setRange(name);setLimit(40);setQuery('');}}>{name} <b>{groups[i].length}</b></button>)}</div>
   <div className="desk-sub"><p>Verify recorded dates and internal targets against the official calendar.</p>
     <input aria-label="Filter agenda" placeholder="Client, owner or title" type="search" value={query} onChange={e=>{setLimit(40);setQuery(e.target.value);}}/></div>
   <AgendaCheck today={today} entries={list}/>
   <p className="desk-privacy">Import .ics files manually. Verify alerts and any changes.</p>
   <CalendarPack today={today} entries={list}/>
   <div aria-live="polite">{downloaded&&<p className="desk-success">{downloaded}</p>}</div>
   {!filtered.length&&<p className="desk-sub">No matching entries. Check your calendar independently.</p>}
   {filtered.slice(0,limit).map((e,i)=>{
     const d=dayGap(today,e.day);
     const id=e.taskId;
     return <div key={e.key}>
       {e.day!==filtered[i-1]?.day && <h3 className="desk-date" data-risk={d<0}>{short(e.day)} {d<0?' · '+(-d)+'d past':d===0?' · Today':d===1?' · Tomorrow':''}</h3>}
       <div className="desk-meeting">
         <span>{time(e)}<small>{e.kind==='Target'?'Internal target':e.kind}</small></span>
         <button type="button" disabled={!e.matter} onClick={()=>e.matter&&open(e.matter)}><b>{e.label}</b><small>{e.client}{e.owner?' · '+e.owner:''}</small></button>
         <div>
          {e.kind!=='Target' && d>=0&&<button type="button" onClick={()=>{download(e);setDownloaded('Calendar file created for '+short(e.day)+'. Import it and verify the alert in your calendar.');}}>Save .ics</button>}
          {e.matter&&<button type="button" onClick={()=>add(e.matter!)}>Follow up</button>}
          {id && <button type="button" aria-label={'Mark done · '+e.label} disabled={!taskSaves.ready||taskSaves.busy||taskSaves.recovery.length>=32||taskSaves.recovery.some(r=>r.id===id)} onClick={()=>void updateTaskStatus(id,'done')}>Done</button>}
         </div>
       </div>
     </div>;
   })}
   {filtered.length>limit&&<button type="button" className="desk-more" onClick={()=>setLimit(limit+40)}>Show more · {filtered.length-limit} left</button>}
 </section>;
}
