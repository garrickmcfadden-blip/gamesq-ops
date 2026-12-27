import { localDay } from './calendar-day';
import { taskKey } from './task-saves';
import { isOpenMatter, type BriefRow } from './daily-brief';
import type { FileReview } from './file-check';
import type { Matter, MatterMilestone, Task } from './types';

type Identity=Pick<Matter,'id'|'client'|'title'|'claimNumber'|'incidentDate'|'archived'|'status'|'stage'|'nextAction'|'owner'|'statute'>;
export type ReviewFacts = { identity:string; stage:string; contact:string; plan:string; calendar:string };
export const areas = {identity:'File identity or status',stage:'Stage or milestones',contact:'Client contact',plan:'Tasks or next step',calendar:'Recorded dates'} as const;

// Compare calendar fields as entered days and task deadlines as instants.
// Only the fields used in the review are retained, in memory for this tab.
export function reviewFacts(m:Identity, history:BriefRow['history'], tasks:Task[], dates?:MatterMilestone, source?:FileReview['source']):ReviewFacts {
  if (!isOpenMatter(m) || dates && dates.matterId!==m.id) throw Error('File unavailable');
  const day = (v?:string) => {
    if (!v) return '';
    if (!localDay(v)) throw Error('Check calendar date');
    return v.slice(0,10);
  };
  const ids=new Set<string>();
  const actions=tasks.filter(t=>t.status!=='done').map(t=>{
    if (t.matterId!==m.id || ids.has(t.id) || !/(?:Z|[+-]\d\d(?::?\d\d)?)$/.test(t.due)) throw Error('Check task');
    ids.add(t.id);
    return taskKey(t);
  }).sort();
  return {
    identity:JSON.stringify([m.id,m.client,m.title,m.status,m.claimNumber||'',day(m.incidentDate),m.owner]),
    stage:JSON.stringify([m.stage,day(dates?.demandSentAt),day(dates?.complaintFiledAt),day(dates?.settlementReachedAt),day(dates?.clientCheckSentAt)]),
    contact:JSON.stringify([history.reached,history.attempted,source?.id,source?.logged]),
    plan:JSON.stringify([m.nextAction,actions]),
    calendar:JSON.stringify([day(m.statute),day(dates?.discoveryResponsesDueAt),day(dates?.trialDate),day(dates?.mediationScheduledAt),day(dates?.mediationCompletedAt)]),
  };
}

export function changedAreas(a:ReviewFacts,b:ReviewFacts) {
  return (Object.keys(areas) as (keyof ReviewFacts)[]).filter(key=>a[key]!==b[key]).map(key=>areas[key]);
}

export function checkProgress(file:FileReview) {
  const {matter,history}=file.row;
  const missing:string[]=[];
  if (!matter.client.trim()||!matter.title.trim()) missing.push('file identity');
  if (file.statusMissing) missing.push('file status');
  if (file.signal) missing.push(file.signal==='Verify stage' ? 'stage' : 'reconcile stage with recorded milestone');
  if (!history.reached) missing.push('last conversation');
  if (!file.steps.length) missing.push('next task');
  else if (file.flags.plan) missing.push('task details');
  let facts:ReviewFacts|undefined;
  if (!missing.length) {
    try { facts=reviewFacts(matter, history, file.steps.map(s=>s.task), file.milestone, file.source); }
    catch { missing.push('task or date format'); }
  }
  return {missing,facts};
}

export type CheckSession = {
  ids: string[];
  label: string;
  current?: string;
  reviewed: Map<string,ReviewFacts>;
  deferred: Set<string>;
  paused?: boolean;
  bookmarkDay?: string;
};
export function startReview(files:FileReview[],label:string):CheckSession {
  const ids=Array.from(new Set(files.map(f=>f.row.matter.id)));
  return {ids,label,current:ids[0],reviewed:new Map(),deferred:new Set()};
}

export function reviewEntries(session:CheckSession, files:FileReview[]) {
  const lookup=new Map(files.map(file=>[file.row.matter.id,file]));
  return session.ids.map(id=>{
    const file=lookup.get(id);
    const before=session.reviewed.get(id);
    const current=before && file ? checkProgress(file).facts : undefined;
    const state:'unavailable'|'reviewed'|'changed'|'deferred'|'remaining'=!file?'unavailable':before
      ? (current && !changedAreas(before,current).length?'reviewed':'changed')
      : session.deferred.has(id)?'deferred':'remaining';
    return {id,file,state};
  });
}

// A fixed set of IDs survives filtering, new intakes, repairs and reordering.
// A removed file gets no inferred outcome and can never be replaced by its neighbor.
export function advanceReview(session:CheckSession,files:FileReview[],facts?:ReviewFacts):CheckSession {
  const {current}=session;
  if (!current) return session;
  const reviewed=new Map(session.reviewed),deferred=new Set(session.deferred);
  if (facts) {
    const live=files.find(file=>file.row.matter.id===current);
    const expected=live && checkProgress(live).facts;
    if (!expected || changedAreas(facts,expected).length) return session;
    reviewed.set(current,facts);deferred.delete(current);
  } else {
    reviewed.delete(current);deferred.add(current);
  }
  const next={...session,reviewed,deferred};
  const entries=reviewEntries(next,files);
  const index=entries.findIndex(e=>e.id===current);
  next.current=[...entries.slice(index+1),...entries.slice(0,index)].find(e=>e.state==='remaining'||e.state==='changed')?.id;
  return next;
}
