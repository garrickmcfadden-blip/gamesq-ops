import { defaultThresholds, KPIThresholds } from './settings';
import type { Matter, Task, ActivityItem } from './types';
import { dayGap, localDay, taskUrgencyWeight } from './calendar-day';
import { openProjections, summarizeAmounts, type AmountRow } from './firm-economics';

export interface MatterMilestone {
  matterId: string;
  leadCreatedAt?: string;
  retainerSentAt?: string;
  retainerSignedAt?: string;
  recordsFirstOrderedAt?: string;
  recordsReceivedAt?: string;
  demandSentAt?: string;
  firstOfferAt?: string;
  defendantAnswerReceivedAt?: string;
  disclosureStatementSentAt?: string;
  firstDiscoverySentAt?: string;
  complaintFiledAt?: string;
  serviceCompletedAt?: string;
  discoveryResponsesDueAt?: string;
  depositionsCompletedAt?: string;
  mediationScheduledAt?: string;
  mediationCompletedAt?: string;
  trialDate?: string;
  settlementReachedAt?: string;
  settlementPaperworkReceivedAt?: string;
  settlementPaperworkSentAt?: string;
  settlementCheckReceivedAt?: string;
  clientCheckSentAt?: string;
}

export interface KPIStat {
  label: string;
  value: string;
  detail: string;
}

export interface KPIWarning {
  matterId: string;
  label: string;
  detail: string;
  severity: 'high' | 'medium';
}

export interface LitigationDeadline {
  label: string;
  due?: string;
  status: 'complete' | 'overdue' | 'soon' | 'upcoming' | 'missing';
  detail: string;
}

export interface SourceKPI {
  source: string;
  matterCount: number;
  pipelineValue: number | null;
  projectedCount: number;
  projections: AmountRow[];
  avgLeadToSign: number | null;
  avgFileAge: number | null;
  avgRecordsToDemand: number | null;
  avgDemandToOffer: number | null;
}

// Milestones are edited as calendar dates, including when Supabase returns
// them as midnight UTC. Keep the same date displayed by the matter editor.
function milestoneDay(value?: string) {
  return localDay(value?.slice(0, 10));
}

function daysBetween(start?: string, end?: string) {
  const a = milestoneDay(start);
  const b = milestoneDay(end);
  return a && b ? Math.max(0, dayGap(a, b)) : null;
}

function overdueForActiveMatters(matters: Matter[], tasks: Task[], today: string) {
  const ids = new Set(matters.filter(matter => !matter.archived).map(matter => matter.id));
  return tasks.filter(task => ids.has(task.matterId) && task.status !== 'done' && taskUrgencyWeight(task.due, today) === 100);
}

function avg(values: Array<number | null>) {
  const filtered = values.filter((v): v is number => v !== null);
  if (!filtered.length) return null;
  return Math.round(filtered.reduce((sum, v) => sum + v, 0) / filtered.length);
}

function daysSince(value: string | undefined, today: string) {
  return daysBetween(value, today);
}

function addDays(value: string | undefined, days: number) {
  const day = milestoneDay(value);
  if (!day) return undefined;
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

function deadlineStatus(today: string, due?: string, completed?: string): LitigationDeadline['status'] {
  if (milestoneDay(completed)) return 'complete';
  const day = milestoneDay(due);
  if (!day) return 'missing';
  const days = dayGap(today, day);
  if (days < 0) return 'overdue';
  if (days <= 14) return 'soon';
  return 'upcoming';
}

function formatShortDate(value?: string) {
  const day = milestoneDay(value);
  if (!day) return '—';
  return new Date(day + 'T00:00:00Z').toLocaleDateString([], { timeZone: 'UTC', month: 'numeric', day: 'numeric', year: 'numeric' });
}

export function buildLitigationDeadlines(milestone?: MatterMilestone, today = localDay(new Date())!): LitigationDeadline[] {
  if (!milestone) return [];
  const disclosureDue = addDays(milestone.defendantAnswerReceivedAt, 40);
  const firstDiscoveryDue = addDays(milestone.defendantAnswerReceivedAt, 30);
  const discoveryResponsesDue = milestone.discoveryResponsesDueAt || addDays(milestone.firstDiscoverySentAt, 30);

  return [
    {
      label: 'Rule 26.1 Disclosure',
      due: disclosureDue,
      status: deadlineStatus(today, disclosureDue, milestone.disclosureStatementSentAt),
      detail: milestone.disclosureStatementSentAt ? `Sent ${formatShortDate(milestone.disclosureStatementSentAt)}` : 'Target: 40 days after Defendant Answer',
    },
    {
      label: 'First Discovery Sent',
      due: firstDiscoveryDue,
      status: deadlineStatus(today, firstDiscoveryDue, milestone.firstDiscoverySentAt),
      detail: milestone.firstDiscoverySentAt ? `Sent ${formatShortDate(milestone.firstDiscoverySentAt)}` : 'Internal target: 30 days after Defendant Answer',
    },
    {
      label: 'Discovery Responses Due',
      due: discoveryResponsesDue,
      status: deadlineStatus(today, discoveryResponsesDue),
      detail: milestone.discoveryResponsesDueAt ? 'Manual due date' : 'Auto target: 30 days after first discovery sent',
    },
    {
      label: 'Mediation',
      due: milestone.mediationScheduledAt,
      status: deadlineStatus(today, milestone.mediationScheduledAt, milestone.mediationCompletedAt),
      detail: milestone.mediationCompletedAt ? `Completed ${formatShortDate(milestone.mediationCompletedAt)}` : 'Set or complete mediation date',
    },
    {
      label: 'Trial',
      due: milestone.trialDate,
      status: deadlineStatus(today, milestone.trialDate),
      detail: 'Trial date anchor for future pretrial deadlines',
    },
  ];
}

export function buildKpis(matters: Matter[], tasks: Task[], milestones: MatterMilestone[], today = localDay(new Date())!, activity: ActivityItem[] = [], staleDays = defaultThresholds.staleMatterDays): KPIStat[] {
  const milestoneMap = new Map(milestones.map((m) => [m.matterId, m]));
  const leadToSign = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.leadCreatedAt, m?.retainerSignedAt);
  }));
  const retainerToSign = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.retainerSentAt, m?.retainerSignedAt);
  }));
  const fileAge = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysSince(m?.retainerSignedAt, today);
  }));
  const recordsToDemand = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.recordsFirstOrderedAt, m?.demandSentAt);
  }));
  const demandToOffer = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.demandSentAt, m?.firstOfferAt);
  }));
  const demandToSettlement = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.demandSentAt, m?.settlementReachedAt);
  }));
  const answerToDisclosure = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.defendantAnswerReceivedAt, m?.disclosureStatementSentAt);
  }));
  const answerToFirstDiscovery = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.defendantAnswerReceivedAt, m?.firstDiscoverySentAt);
  }));
  const settlementPaperworkTurnaround = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.settlementPaperworkReceivedAt, m?.settlementPaperworkSentAt);
  }));
  const settlementCheckTurnaround = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.settlementCheckReceivedAt, m?.clientCheckSentAt);
  }));
  const settlementToClientCheck = avg(matters.map((matter) => {
    const m = milestoneMap.get(matter.id);
    return daysBetween(m?.settlementReachedAt, m?.clientCheckSentAt);
  }));
  const byMatter = new Map<string,string>();
  const log = (id:string, raw?:string) => {
    const day = localDay(raw);
    if(day && day <= today && day > (byMatter.get(id) || '')) byMatter.set(id,day);
  };
  for (const entry of activity) log(entry.matterId,entry.createdAt);
  let staleMatters = 0, unknown = 0;
  for (const m of matters) {
    if(m.archived || /^(?:closed|file closed|archived|declined)$/i.test(m.status?.trim())) continue;
    for(const note of m.notes || []) log(m.id,note.createdAt);
    const last = byMatter.get(m.id);
    if(!last) unknown++;
    else if(dayGap(last,today)>=staleDays) staleMatters++;
  }
  const overdueTasks = overdueForActiveMatters(matters, tasks, today).length;
  const statuteRisk = matters.filter((matter) => {
    const statute = localDay(matter.statute);
    return !matter.archived && statute && dayGap(today, statute) <= 90;
  }).length;

  return [
    { label: 'Lead → Signed', value: leadToSign !== null ? `${leadToSign}d` : '—', detail: 'Average days from lead created to retainer signed' },
    { label: 'Retainer → Signed', value: retainerToSign !== null ? `${retainerToSign}d` : '—', detail: 'Average days from retainer sent to signed' },
    { label: 'Avg File Age', value: fileAge !== null ? `${fileAge}d` : '—', detail: 'Average days since retainer signed' },
    { label: 'Records → Demand', value: recordsToDemand !== null ? `${recordsToDemand}d` : '—', detail: 'Average days from first records order to demand sent' },
    { label: 'Demand → Offer', value: demandToOffer !== null ? `${demandToOffer}d` : '—', detail: 'Average days from demand sent to first offer' },
    { label: 'Demand → Settlement', value: demandToSettlement !== null ? `${demandToSettlement}d` : '—', detail: 'Average days from demand sent to settlement' },
    { label: 'Answer → Disclosure', value: answerToDisclosure !== null ? `${answerToDisclosure}d` : '—', detail: 'Average days from Defendant Answer to Disclosure Statement sent' },
    { label: 'Answer → Discovery', value: answerToFirstDiscovery !== null ? `${answerToFirstDiscovery}d` : '—', detail: 'Average days from Defendant Answer to first discovery sent' },
    { label: 'Settle Docs Turnaround', value: settlementPaperworkTurnaround !== null ? `${settlementPaperworkTurnaround}d` : '—', detail: 'Average days from settlement paperwork received to sent back' },
    { label: 'Check → Client Check', value: settlementCheckTurnaround !== null ? `${settlementCheckTurnaround}d` : '—', detail: 'Average days from settlement check received to client check sent' },
    { label: 'Settlement → Client Check', value: settlementToClientCheck !== null ? `${settlementToClientCheck}d` : '—', detail: 'Average days from settlement reached to client check sent' },
    { label: 'Activity to review', value: `${staleMatters}`, detail: `Last logged activity or note ≥ ${staleDays} days ago · ${unknown} undated open files` },
    { label: 'Overdue Tasks', value: `${overdueTasks}`, detail: 'Open tasks on active matters due before today' },
    { label: 'Statute Risk', value: `${statuteRisk}`, detail: 'Matters with statute inside 90 days' },
  ];
}

export function buildWarnings(matters: Matter[], tasks: Task[], milestones: MatterMilestone[], thresholds: KPIThresholds = defaultThresholds, today = localDay(new Date())!): KPIWarning[] {
  const milestoneMap = new Map(milestones.map((m) => [m.matterId, m]));
  const warnings: KPIWarning[] = [];

  for (const matter of matters) {
    if (matter.archived) continue;
    const milestone = milestoneMap.get(matter.id);
    const recordsToDemand = daysBetween(milestone?.recordsFirstOrderedAt, milestone?.demandSentAt);
    const demandAge = daysSince(milestone?.demandSentAt, today);
    const retainerOutstanding = milestone?.retainerSentAt && !milestone?.retainerSignedAt ? daysSince(milestone.retainerSentAt, today) : null;
    const litigationDeadlines = buildLitigationDeadlines(milestone, today);

    if (recordsToDemand !== null && recordsToDemand > thresholds.recordsToDemandDays) {
      warnings.push({ matterId: matter.id, label: 'Slow demand cycle', detail: `${recordsToDemand} days from records order to demand`, severity: 'medium' });
    }
    if (milestone?.demandSentAt && !milestone?.firstOfferAt && demandAge !== null && demandAge > thresholds.demandWithoutOfferDays) {
      warnings.push({ matterId: matter.id, label: 'Demand aging without offer', detail: `${demandAge} days since demand sent`, severity: 'high' });
    }
    if (retainerOutstanding !== null && retainerOutstanding > thresholds.unsignedRetainerDays) {
      warnings.push({ matterId: matter.id, label: 'Unsigned retainer aging', detail: `${retainerOutstanding} days since retainer sent`, severity: 'medium' });
    }
    for (const deadline of litigationDeadlines) {
      if (deadline.status === 'overdue' || deadline.status === 'soon') {
        warnings.push({ matterId: matter.id, label: deadline.status === 'overdue' ? 'Litigation deadline overdue' : 'Litigation deadline soon', detail: `${deadline.label}: ${formatShortDate(deadline.due)}`, severity: deadline.status === 'overdue' ? 'high' : 'medium' });
      }
    }
  }

  for (const task of overdueForActiveMatters(matters, tasks, today)) {
    warnings.push({ matterId: task.matterId, label: 'Overdue task', detail: task.title, severity: 'high' });
  }

  return warnings;
}

export function buildSourceKpis(matters: Matter[], milestones: MatterMilestone[], today = localDay(new Date())!): SourceKPI[] {
  const milestoneMap = new Map(milestones.map((m) => [m.matterId, m]));
  const groups = new Map<string, AmountRow[]>();

  for (const row of openProjections(matters)) {
    const key = row.matter.sourceType?.trim() || '';
    const bucket = groups.get(key) ?? [];
    bucket.push(row);
    groups.set(key, bucket);
  }

  return Array.from(groups.entries()).map(([source, projections]) => {
    const groupedMatters = projections.map(row => row.matter);
    const leadToSign = avg(groupedMatters.map((matter) => {
      const m = milestoneMap.get(matter.id);
      return daysBetween(m?.leadCreatedAt, m?.retainerSignedAt);
    }));
    const fileAge = avg(groupedMatters.map((matter) => {
      const m = milestoneMap.get(matter.id);
      return daysSince(m?.retainerSignedAt, today);
    }));
    const recordsToDemand = avg(groupedMatters.map((matter) => {
      const m = milestoneMap.get(matter.id);
      return daysBetween(m?.recordsFirstOrderedAt, m?.demandSentAt);
    }));
    const demandToOffer = avg(groupedMatters.map((matter) => {
      const m = milestoneMap.get(matter.id);
      return daysBetween(m?.demandSentAt, m?.firstOfferAt);
    }));
    const { total: pipelineValue, recorded: projectedCount } = summarizeAmounts(projections);

    return {
      source,
      matterCount: groupedMatters.length,
      pipelineValue,
      projectedCount,
      projections,
      avgLeadToSign: leadToSign,
      avgFileAge: fileAge,
      avgRecordsToDemand: recordsToDemand,
      avgDemandToOffer: demandToOffer,
    };
  }).sort((a, b) => {
    if (a.pipelineValue === null || b.pipelineValue === null) {
      return Number(a.pipelineValue === null) - Number(b.pipelineValue === null);
    }
    return b.pipelineValue - a.pipelineValue;
  });
}

export function matterTiming(matter: Matter, milestone?: MatterMilestone, today = localDay(new Date())!) {
  return [
    { label: 'Lead → Signed', value: daysBetween(milestone?.leadCreatedAt, milestone?.retainerSignedAt) },
    { label: 'Retainer Sent → Signed', value: daysBetween(milestone?.retainerSentAt, milestone?.retainerSignedAt) },
    { label: 'File Age', value: daysSince(milestone?.retainerSignedAt, today) },
    { label: 'Records Ordered → Demand', value: daysBetween(milestone?.recordsFirstOrderedAt, milestone?.demandSentAt) },
    { label: 'Demand → First Offer', value: daysBetween(milestone?.demandSentAt, milestone?.firstOfferAt) },
    { label: 'Demand → Settlement', value: daysBetween(milestone?.demandSentAt, milestone?.settlementReachedAt) },
    { label: 'Answer → Disclosure', value: daysBetween(milestone?.defendantAnswerReceivedAt, milestone?.disclosureStatementSentAt) },
    { label: 'Answer → Discovery', value: daysBetween(milestone?.defendantAnswerReceivedAt, milestone?.firstDiscoverySentAt) },
    { label: 'Settlement Docs → Returned', value: daysBetween(milestone?.settlementPaperworkReceivedAt, milestone?.settlementPaperworkSentAt) },
    { label: 'Check Received → Client Check', value: daysBetween(milestone?.settlementCheckReceivedAt, milestone?.clientCheckSentAt) },
    { label: 'Settlement → Client Check', value: daysBetween(milestone?.settlementReachedAt, milestone?.clientCheckSentAt) },
    { label: 'Days Since Last Activity', value: null },
  ].map((item) => ({ ...item, display: item.value === null ? '—' : `${item.value}d` }));
}
