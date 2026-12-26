import type { Matter, Task, EventItem, MatterMilestone } from './types';
import { buildLitigationDeadlines } from './kpi';
import { localDay } from './calendar-day';

export type AgendaEntry = {
  key: string; client: string; matter?: string; label: string; day: string; kind: 'Task'|'Event'|'Recorded'|'Target';
  owner?:string; time?:string; taskId?:string;
};

export function listAgenda(matters:Pick<Matter, 'id'|'client'|'archived'|'statute'>[], milestones:MatterMilestone[], tasks:Task[], events:EventItem[], today:string){
  const index=new Map(matters.map(m=>[m.id,m]));
  const milestonesById=new Map(milestones.map(m=>[m.matterId,m]));
  const result:AgendaEntry[]=[];
  for(const task of tasks){
    const m=index.get(task.matterId);
    const day=localDay(task.due);
    if(!m || m.archived || task.status==='done'||!day)continue;
    result.push({key:'task-'+task.id,taskId:task.id,matter:m.id,client:m.client,label:task.title,day,kind:'Task',owner:task.owner,time:task.due.length>10?task.due:undefined});
  }
  for(const e of events){
    const day=localDay(e.startsAt);
    if(!day||day<today)continue;
    result.push({key:'event-'+e.id,matter:e.matterId,client:e.matterId?index.get(e.matterId)?.client||'Event':'Firm',label:e.title,day,kind:'Event',time:e.startsAt?.length===10?undefined:e.startsAt});
  }
  for(const m of matters){
    if(m.archived)continue;
    const d=milestonesById.get(m.id);
    const statute=localDay(m.statute?.slice(0,10));
    if(statute)result.push({key:'statute-'+m.id,matter:m.id,client:m.client,label:'Statute date',day:statute,kind:'Recorded'});
    for(const [i,item] of buildLitigationDeadlines(d,today).entries()){
      const day=localDay(item.due?.slice(0,10));
      if(!day||item.status==='complete')continue;
      const target=i<2 || (i===2&&!d?.discoveryResponsesDueAt);
      result.push({key:'deadline-'+i+'-'+m.id,matter:m.id,client:m.client,label:item.label,day,kind:target?'Target':'Recorded'});
    }
  }
  return result.sort((a,b)=>a.day.localeCompare(b.day)||(a.time?Date.parse(a.time):0)-(b.time?Date.parse(b.time):0)||a.client.localeCompare(b.client));
}

// The file is created on the device. No client, title, firm matter ID or notes go in it.
export function calendarReminder(entry:AgendaEntry, id:string, now=new Date()) {
  if(entry.kind==='Target'||localDay(entry.day)!==entry.day) throw new Error('Verify a recorded date first.');
  const stamp=(date:Date)=>date.toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  const start=entry.time?'DTSTART:'+stamp(new Date(entry.time)):'DTSTART;VALUE=DATE:'+entry.day.replaceAll('-','');
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//GAMESQ//Mission Control//EN','BEGIN:VEVENT',
    'UID:'+id+'@mission.gamesqlaw.com','DTSTAMP:'+stamp(now),start,'SUMMARY:Mission Control - review agenda',
    'DESCRIPTION:Open Mission Control and check the official calendar.',
    'URL:https://mission.gamesqlaw.com/','BEGIN:VALARM','TRIGGER:-P1D','ACTION:DISPLAY','DESCRIPTION:Review Mission Control',
    'END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
}
