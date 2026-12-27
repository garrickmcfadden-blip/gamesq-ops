import { dayGap, localDay } from './calendar-day';
import { isOpenMatter } from './open-matter';
import type { ActivityItem, Matter, MatterMilestone } from './types';

export const careLabels = {
  scheduled: 'Visit scheduled',
  completed: 'Visit completed',
  none: 'No visit planned',
  barrier: 'Barrier reported',
  resolved: 'Barrier addressed',
} as const;
export type CareKind = keyof typeof careLabels;
type CareActivity = Pick<ActivityItem, 'matterId' | 'summary'> & { type: 'note' };
type Update = { kind: CareKind; day: string; asOf: string; logged: number };
type History = {
  start: string;
  completed?: string;
  completedDays: Set<string>;
  plan?: Update;
  obstacle?: Update;
};
export type CareStatus = {
  matterId: string;
  alert?: 'barrier' | 'confirm' | 'stale' | 'unknown';
  label: string;
  day?: string;
  detail: string;
  scheduled?: string;
  completed?: string;
  completedDays: ReadonlySet<string>;
  noVisit?: string;
  planUpdated?: string;
  barrier?: string;
  barrierUpdated?: string;
};

function validDay(day: string) {
  return !!day && localDay(day) === day && day >= '1900-01-01';
}

export function careStart(matter: Matter) {
  const incident = matter.incidentDate?.slice(0, 10);
  return validDay(incident) ? incident : '1900-01-01';
}

// A plan has two dates. Preserve the day it was checked even after the visit date passes.
function summary(kind: CareKind, day: string, asOf: string) {
  return 'Care · ' + careLabels[kind] + ' · ' + day + (kind === 'scheduled' ? ' · As of ' + asOf : '');
}

function parse(item: ActivityItem, today: string): Update | undefined {
  if (item.type !== 'note' || !item.id || item.id.startsWith('activity-') || !item.summary?.startsWith('Care · ')) return;
  const [, label, day, checked] = item.summary.split(' · ');
  const kind = (Object.keys(careLabels) as CareKind[]).find(k => careLabels[k] === label);
  if (!kind || !validDay(day)) return;
  const asOf = kind === 'scheduled' ? checked?.slice(6) : day;
  const loggedDay = localDay(item.createdAt);
  if (!validDay(asOf) || asOf > day || asOf > today || !loggedDay || loggedDay > today ||
      item.summary !== summary(kind, day, asOf)) return;
  const logged = Date.parse(item.createdAt.length === 10 ? item.createdAt
    : item.createdAt.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
  if (!Number.isFinite(logged)) return;
  // The shared timestamp may be UTC even when the update was entered in a
  // different zone. Reject a day that was still in the future even at UTC+14.
  if (asOf > loggedDay && (item.createdAt.length === 10 || !/(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(item.createdAt) ||
      Date.parse(asOf) > logged + 14 * 3_600_000)) return;
  return { kind, day, asOf, logged };
}

export { parse as parseCareActivity };

// The reported day takes precedence over the order in which a file was filled in.
// On an exact time tie retain the question that still needs an answer.
function newer(next: Update, previous?: Update) {
  if (!previous || next.asOf !== previous.asOf) return !previous || next.asOf > previous.asOf;
  if (next.logged !== previous.logged) return next.logged > previous.logged;
  if (next.kind === previous.kind) return next.day < previous.day;
  return next.kind === 'barrier' || next.kind === 'scheduled';
}

function status(matterId: string, history: History, today: string): CareStatus {
  const { plan, obstacle, completed, completedDays } = history;
  // A completion on another date cannot establish what happened at a scheduled visit.
  const scheduled = plan?.kind === 'scheduled' && !completedDays.has(plan.day) ? plan.day : undefined;
  const noVisit = plan?.kind === 'none' && (!completed || completed <= plan.day) ? plan.day : undefined;
  const barrier = obstacle?.kind === 'barrier' ? obstacle.day : undefined;
  const facts = { matterId, completed, completedDays, scheduled, noVisit, barrier,
    planUpdated: plan?.asOf, barrierUpdated: obstacle?.day };
  if (barrier) return { ...facts, alert: 'barrier', day: barrier, label: 'Call about a reported barrier',
    detail: 'Ask what got in the way and what help the client wants. Mark the barrier addressed only after follow-up.' };
  if (scheduled && scheduled < today) return { ...facts, alert: 'confirm', day: scheduled,
    label: 'Confirm the scheduled visit', detail: 'Ask whether the visit took place or the plan changed.' };
  const latest = completed && (!plan || completed > plan.asOf) ? completed : plan?.asOf;
  if (!latest) return { ...facts, alert: 'unknown', label: 'No visit update on file',
    detail: 'Check history, then ask whether the client has a visit planned with their own clinician.' };
  const age = dayGap(latest, today);
  if (age >= 14) return { ...facts, alert: 'stale', day: latest, label: 'Check for a change in plans',
    detail: (latest === completed ? 'The last reported visit' : 'The last plan update') + ' was ' + age +
      ' days ago. Ask what changed and whether anything got in the way.' };
  if (scheduled) return { ...facts, day: scheduled, label: scheduled === today ? 'Visit scheduled today' : 'Next visit scheduled',
    detail: 'Check the outcome with the client before recording a completed visit.' };
  if (noVisit) return { ...facts, day: noVisit, label: 'No visit planned',
    detail: 'Ask what has changed at the next check-in.' };
  return { ...facts, day: completed, label: 'Visit completed',
    detail: 'Ask the client whether there is a next visit or a change of plans.' };
}

export function careReviews(matters: readonly Matter[], milestones: readonly MatterMilestone[],
  activity: readonly ActivityItem[], today: string): Map<string, CareStatus> {
  const results = new Map<string, CareStatus>();
  if (!validDay(today)) return results;
  const settled = new Set(milestones.filter(m => m.settlementReachedAt || m.clientCheckSentAt).map(m => m.matterId));
  const histories = new Map<string, History>();
  for (const m of matters) {
    if (m.id && m.stage === 'Treatment' && isOpenMatter(m) && !settled.has(m.id)) {
      histories.set(m.id, { start: careStart(m), completedDays: new Set() });
    }
  }
  for (const item of activity) {
    const history = histories.get(item.matterId);
    if (!history) continue;
    const update = parse(item, today);
    if (!update || update.asOf < history.start) continue;
    if (update.kind === 'completed') {
      history.completedDays.add(update.day);
      if (!history.completed || update.day > history.completed) history.completed = update.day;
    } else if (update.kind === 'scheduled' || update.kind === 'none') {
      if (newer(update, history.plan)) history.plan = update;
    } else if (newer(update, history.obstacle)) history.obstacle = update;
  }
  for (const [id, history] of histories) results.set(id, status(id, history, today));
  return results;
}

export function careDraft(matter: Matter, current: CareStatus, kind: CareKind, day: string, today: string):
  { entry?: CareActivity; error?: string } {
  if (!matter.id || current.matterId !== matter.id || matter.stage !== 'Treatment' || !isOpenMatter(matter) ||
      !Object.hasOwn(careLabels, kind) || !validDay(today)) return { error: 'Reopen the intended treatment matter.' };
  if (!validDay(day)) return { error: 'Choose a valid calendar date.' };
  const start = careStart(matter);
  if (day < start || today < start) return { error: 'Check the date against the incident date.' };
  if (kind === 'scheduled') {
    if (day < today) return { error: 'Choose today or a future visit date.' };
    if (current.scheduled === day && current.planUpdated === today) return { error: 'This visit is already scheduled in the log.' };
  } else if (day > today) return { error: 'Use today or an earlier date for this update.' };
  if ((kind === 'scheduled' || kind === 'completed') && current.completedDays.has(day)) {
    return { error: 'A completed visit is already logged for that date.' };
  }
  if (kind === 'none') {
    if (current.noVisit === day) return { error: 'This update is already logged.' };
    if ((current.planUpdated && day < current.planUpdated) || (current.completed && day < current.completed)) {
      return { error: 'A newer visit update is on file. Check the current plan.' };
    }
  }
  if (kind === 'barrier' && current.barrier) return { error: 'A call is already flagged.' };
  if (kind === 'resolved' && !current.barrier) return { error: 'No barrier is open.' };
  if ((kind === 'barrier' || kind === 'resolved') && current.barrierUpdated && day < current.barrierUpdated) {
    return { error: 'Check the date of the latest barrier update.' };
  }
  return { entry: { matterId: matter.id, type: 'note', summary: summary(kind, day, today) } };
}
