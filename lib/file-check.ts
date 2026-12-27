import { dayGap, localDay } from './calendar-day';
import { touchText, type BriefRow } from './daily-brief';
import type { IdentityCheck } from './file-identity';
import { taskPlanNeeds } from './task-saves';
import type { ActivityItem, MatterMilestone, Task } from './types';

export const checkFilters = [
  ['all', 'All open'], ['plan', 'Task gaps'], ['contact', 'Conversation'],
  ['stage', 'Stage'], ['dates', 'Dates'], ['shared', 'Shared details'],
] as const;
export type CheckFilter = typeof checkFilters[number][0];
const stages = new Set(['Intake', 'Treatment', 'Demand', 'Litigation', 'Resolution']);

function stageSignal(stage: string, milestone: MatterMilestone | undefined, today: string) {
  const past = (value?: string) => {
    const day = localDay(value?.slice(0,10));
    return day && day <= today;
  };
  if (!stages.has(stage)) return 'Verify stage';
  if (stage === 'Resolution' || !milestone) return;
  if (past(milestone.settlementReachedAt) || past(milestone.clientCheckSentAt)) return 'Settlement or payment recorded';
  if (stage !== 'Litigation' && past(milestone.complaintFiledAt)) return 'Complaint recorded';
  if ((stage === 'Intake' || stage === 'Treatment') && past(milestone.demandSentAt)) return 'Demand recorded';
}

function calendarSignals(row: BriefRow, m: MatterMilestone|undefined, today: string) {
  const dates = [
    ['Statute', row.matter.statute], ['Discovery response', m?.discoveryResponsesDueAt],
    ['Trial', m?.trialDate], ['Mediation', m?.mediationCompletedAt ? undefined : m?.mediationScheduledAt],
  ] as const;
  return dates.flatMap(([name, value]) => {
    if (!value && name !== 'Statute') return [];
    const day = localDay(value?.slice(0,10));
    return [{name, day, check: !day || dayGap(today,day) <= 14}];
  }).sort((a,b)=>(a.day || 'z').localeCompare(b.day || 'z'));
}

// A late entry has a separate log date. Match only the completed conversation
// marker for this file and day. Repeated entries use the earliest valid log.
export function completionSource(entries:readonly ActivityItem[],id:string,day?:string) {
  if(!day) return;
  const marker=touchText('reached',day);
  return entries.filter(a=>a.matterId===id && a.type==='note' && a.id && !a.id.startsWith('activity-') && a.summary===marker)
    .map(a=>({id:a.id,logged:localDay(a.createdAt)}))
    .sort((a,b)=>(a.logged||'z').localeCompare(b.logged||'z') || a.id.localeCompare(b.id))[0];
}
export function checkFiles(rows: BriefRow[], tasks: Task[], milestones: MatterMilestone[], today: string, activity:readonly ActivityItem[]=[],identities?:ReadonlyMap<string,IdentityCheck>) {
  const sources=new Map<string,ActivityItem[]>();
  for (const item of activity) {
    if(item.type!=='note' || !item.matterId) continue;
    const list=sources.get(item.matterId) || [];
    list.push(item);
    sources.set(item.matterId,list);
  }
  const byId = new Map(milestones.map(m=>[m.matterId,m]));
  const open = new Map<string, Task[]>();
  for (const task of tasks) {
    if (task.status === 'done') continue;
    const bucket = open.get(task.matterId) ?? [];
    bucket.push(task);
    open.set(task.matterId,bucket);
  }
  return rows.map(row=>{
    const {matter, nextContact, unansweredSince} = row;
    const m = byId.get(matter.id);
    // Keep the action, owner and time on one real task. A matter note alone has no due date.
    const steps = (open.get(matter.id) || []).map(task=>{
      const needs = taskPlanNeeds(task);
      const day = localDay(task.due);
      const missing = [!task.title?.trim() && 'action', needs.owner && 'owner', !day && 'date'].filter(Boolean).join(' & ');
      return {task, missing, day};
    }).sort((a,b)=>Number(!!b.missing)-Number(!!a.missing) ||
      (a.day || '').localeCompare(b.day || '') || (Date.parse(a.task.due)-Date.parse(b.task.due) || 0) ||
      a.task.id.localeCompare(b.task.id));
    const dates = calendarSignals(row, m, today);
    const signal = stageSignal(matter.stage, m, today);
    const statusMissing = !matter.status?.trim();
    const identity=identities?.get(matter.id);
    const flags = {
      shared: !!identity?.overlap,
      all: true,
      plan: !steps.length || steps.some(step=>!!step.missing),
      contact: !row.history.reached || !!unansweredSince || !!(nextContact && nextContact <= today),
      stage: !!signal || statusMissing,
      dates: dates.some(d=>d.check),
    };
    const count = Number(flags.plan)+Number(flags.contact)+Number(flags.stage)+Number(flags.dates);
    const time = dates.find(d=>d.day && d.check)?.day;
    const source=completionSource(sources.get(matter.id) || [],matter.id,row.history.reached);
    return {row, identity, steps, dates, signal, statusMissing, milestone:m, flags, count, time, source};
  }).sort((a,b)=>(a.time||'z').localeCompare(b.time||'z') ||
    Number(b.flags.plan)-Number(a.flags.plan) || b.count-a.count ||
    a.row.matter.client.localeCompare(b.row.matter.client) || a.row.matter.id.localeCompare(b.row.matter.id));
}
export type FileReview = ReturnType<typeof checkFiles>[number];

export function checkMatches(file: FileReview, query: string) {
  const {matter} = file.row;
  const words = [matter.client, matter.title, matter.claimNumber, file.identity?.overlap ? file.identity.fileRef : undefined, matter.stage, matter.nextAction, ...file.steps.flatMap(s=>[s.task.title,s.task.owner])].join(' ').toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).every(token=>words.includes(token));
}
