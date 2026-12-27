import { receiptIndex, type reviewReceipt } from './receipt-review';
import { careReviews, type CareStatus } from './care-review';
import { isOpenMatter } from './open-matter';
export { isOpenMatter };
import type { ActivityItem, EventItem, Matter, MatterMilestone, Task, MissionControlSeed } from './types';
import { dayGap, localDay } from './calendar-day';

export const touchLabels = {
  reached: 'Client conversation completed',
  attempted: 'Client contact attempted',
  sent: 'Carrier update sent',
} as const;
export type TouchKind = keyof typeof touchLabels;
export const reminders = ['Return client call', 'Client check-in', 'Review carrier update', 'Check records and bills', 'Check treatment plan', 'Review offer terms', 'Confirm calendar dates', 'Follow up on client payment'] as const;
export type Reminder = typeof reminders[number];

export function touchText(kind: TouchKind, date: string) {
  return touchLabels[kind] + ' · ' + date;
}

type History = Partial<Record<TouchKind, string>>;
type Lane = 'contact' | 'review' | 'promises';
type Reason = { eventId?: string; lane: Lane; rank: number; label: string; day?: string; reminder: Reminder };
export type BriefRow = {
  matter: Matter;
  reasons: Reason[];
  history: History;
  tasks: Task[];
  nextContact?: string;
  unansweredSince?: string;
  carrier?: string;
  prompt: string;
  care?: CareStatus;
  receipt?: ReturnType<typeof reviewReceipt>;
};


function addDays(day: string, count: number) {
  return new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10);
}

// A convenience for choosing a reminder date. This is not a deadline calculation.
export function nextWeekdayAfter(day: string) {
  let next = addDays(day, 1);
  while ([0, 6].includes(new Date(next).getUTCDay())) next = addDays(next, 1);
  return next;
}

export type CallView = 'now' | 'retry' | 'week';

export function clientCallList(rows: BriefRow[], view: CallView, today: string) {
  const contact = (row: BriefRow) => row.reasons.find(reason => reason.lane === 'contact');
  if (view === 'retry') return rows.filter(r => r.unansweredSince)
    .sort((a,b) => a.unansweredSince!.localeCompare(b.unansweredSince!));
  if (view === 'week') return rows.filter(r => r.nextContact && r.nextContact > today && dayGap(today, r.nextContact) <= 7)
    .sort((a,b) => a.nextContact!.localeCompare(b.nextContact!));
  return rows.filter(contact).sort((a,b) => {
    const left = contact(a)!;
    const right = contact(b)!;
    return left.rank - right.rank || (left.day || 'z').localeCompare(right.day || 'z');
  });
}

// These fields are entered as calendar dates in the existing milestone editor.
function milestoneDay(value?: string) { return localDay(value?.slice(0, 10)); }

export function recentHistory(entries: ActivityItem[], today: string) {
  const history = new Map<string, History>();
  for (const entry of entries) {
    // A generic call might be to the carrier. Only count explicit completed events.
    if (entry.type !== 'note' || !entry.summary || entry.id.startsWith('activity-')) continue;
    const day = localDay(entry.summary.slice(-10));
    if (!day || day > today) continue;
    for (const kind of Object.keys(touchLabels) as TouchKind[]) {
      if (entry.summary !== touchText(kind, day)) continue;
      const item = history.get(entry.matterId) ?? {};
      if (!item[kind] || item[kind]! < day) item[kind] = day;
      history.set(entry.matterId, item);
    }
  }
  return history;
}

export function buildBrief(matters: Matter[], milestones: MatterMilestone[], activity: ActivityItem[], tasks: Task[], today: string, offerDays: number, events: EventItem[] = [],
  sources?:Pick<MissionControlSeed,'contacts'|'waitingOn'>) {
  const receipts=sources&&receiptIndex(matters,{milestones,...sources},today);
  const careById = careReviews(matters,milestones,activity,today);
  const schedule = new Map<string, EventItem[]>();
  for (const event of events) {
    if (!event.matterId || localDay(event.startsAt) !== today) continue;
    const list = schedule.get(event.matterId) ?? [];
    list.push(event);
    schedule.set(event.matterId,list);
  }
  const histories = recentHistory(activity, today);
  const dates = new Map(milestones.map(m => [m.matterId, m]));
  const open = new Map<string, Task[]>();
  for (const task of tasks) {
    if (task.status === 'done' || task.owner.trim().toLowerCase() !== 'garrick') continue;
    const items = open.get(task.matterId) ?? [];
    items.push(task);
    open.set(task.matterId, items);
  }
  const rows = matters.filter(isOpenMatter).map((matter): BriefRow => {
    const m = dates.get(matter.id) ?? { matterId: matter.id };
    const history = histories.get(matter.id) ?? {};
    const list = open.get(matter.id) ?? [];
    const reasons: Reason[] = [];
    const flag = (lane: Lane, rank: number, label: string, reminder: Reminder, day?: string) => {
      reasons.push({ lane, rank, label, day, reminder });
    };
    const care = careById.get(matter.id);
    const receipt=receipts?.get(matter.id);
    if (care?.alert && care.alert !== 'unknown') {
      flag('contact', care.alert === 'barrier' ? 2 : 4, care.label, 'Check treatment plan', care.day);
    }
    for (const event of (schedule.get(matter.id) || []).sort((a,b)=>Date.parse(a.startsAt!)-Date.parse(b.startsAt!))) {
      reasons.push({lane:'review',rank:0,label:event.title,day:today,reminder:'Confirm calendar dates',eventId:event.id});
    }
    const unsettled = !m.settlementReachedAt && !m.clientCheckSentAt;
    const firstOffer = milestoneDay(m.firstOfferAt);
    if (unsettled && firstOffer) flag('review', 1, 'First offer recorded · verify current terms and timing', 'Review offer terms', firstOffer);
    for (const [label, day] of [
      ['Statute date', milestoneDay(matter.statute)],
      ['Discovery response date', milestoneDay(m.discoveryResponsesDueAt)],
      ['Mediation', !m.mediationCompletedAt && milestoneDay(m.mediationScheduledAt)],
      ['Trial date', milestoneDay(m.trialDate)],
    ] as const) {
      if (day && dayGap(today, day) <= 14) flag('review', day <= today ? 0 : 1, label + ' · check calendar', 'Confirm calendar dates', day);
    }
    const entered = milestoneDay(m.leadCreatedAt) || localDay(matter.createdAt);
    let nextContact: string | undefined;
    if (matter.stage === 'Intake' && !history.reached && !m.retainerSignedAt) {
      flag('contact', 2, history.attempted ? 'First conversation still unconfirmed' : 'Confirm first contact', 'Return client call', history.attempted || entered);
    } else if (!m.clientCheckSentAt) {
      if (!history.reached) {
        flag('contact', 6, 'Verify last client conversation', 'Client check-in');
      } else {
        nextContact = addDays(history.reached, 14);
        if (nextContact <= today) flag('contact', 3, 'Two-week check-in due', 'Client check-in', nextContact);
      }
    }
    // Dates have day-level precision. A same-day conversation satisfies the attempt.
    const unansweredSince = !m.clientCheckSentAt && history.attempted &&
      (!history.reached || history.attempted > history.reached) ? history.attempted : undefined;
    if (unansweredSince && !reasons.some(r => r.lane === 'contact' && r.reminder === 'Return client call')) {
      flag('contact', 3, 'Attempt logged · confirm a conversation', 'Return client call', unansweredSince);
    }
    const carrier = [history.sent, m.adjusterNotice2WeekAt, m.adjusterNotice30DayAt, m.adjusterNotice60DayAt, m.adjusterNotice90DayAt]
      .map(milestoneDay).filter((v): v is string => !!v && v <= today).sort().pop();
    if (unsettled && matter.stage === 'Treatment' && !m.demandSentAt) {
      const baseline = carrier || milestoneDay(m.letterOfRepSentAt) || milestoneDay(m.retainerSignedAt);
      const age = baseline ? dayGap(baseline, today) : undefined;
      if (age === undefined || age >= 14) {
        flag('review', age !== undefined && age >= 28 ? 3 : 5, carrier ? 'Review new evidence for the carrier' : 'Check carrier update history', 'Review carrier update', carrier);
      }
    }
    if (unsettled && receipt?.conflicts.length) {
      flag('review', 3, 'Check open request against completion marks', 'Check records and bills');
    } else if (unsettled && !m.demandSentAt && (matter.stage === 'Demand' || matter.stage === 'Treatment')) {
      if (m.medicalRecordsComplete && m.medicalBillsComplete) {
        flag('review', 4, 'Records and bills marked complete · consider demand timing', 'Check records and bills');
      } else if (m.medicalRecordsComplete || m.medicalBillsComplete || matter.stage === 'Demand' || m.recordsReceivedAt) {
        const what = m.medicalRecordsComplete ? 'bills' : m.medicalBillsComplete ? 'records' : 'records and bills';
        flag('review', 5, 'Verify missing ' + what, 'Check records and bills');
      }
    }
    const sent = milestoneDay(m.demandSentAt);
    if (unsettled && !firstOffer && sent && dayGap(sent, today) >= offerDays) {
      flag('review', 4, 'Demand sent · verify carrier response', 'Review carrier update', sent);
    }
    if (m.settlementCheckReceivedAt && !m.clientCheckSentAt) {
      flag('review', 2, 'Settlement check received · confirm client payment', 'Follow up on client payment', milestoneDay(m.settlementCheckReceivedAt));
    }
    for (const task of list) {
      const day = localDay(task.due);
      if (day) flag('promises', day <= today ? 0 : 7, task.title, 'Client check-in', day);
    }
    const prompt = firstOffer && unsettled ? 'What would the client keep after fees, costs and unresolved obligations? Verify the release and the response date.'
      : matter.stage === 'Intake' ? '“You can ask me questions before you decide to hire anyone. What would you like help with?”'
      : matter.stage === 'Treatment' ? '“What choices have you had to make that you didn’t have to make before the crash?” Compare the same activity before and after.'
      : matter.stage === 'Demand' ? 'Which record supports the change? What would you leave out, and what could change your mind?'
      : matter.stage === 'Litigation' ? 'What is the strongest competing account? Which witness or record could change the next decision?'
      : 'What is still outstanding before the client can receive their money?';
    reasons.sort((a, b) => a.rank - b.rank || (a.day || 'z').localeCompare(b.day || 'z'));
    return { matter, history, reasons, nextContact, unansweredSince, carrier, tasks: list, prompt, care, receipt };
  });
  return rows.sort((a, b) => (a.reasons[0]?.rank ?? 10) - (b.reasons[0]?.rank ?? 10)
    || (a.reasons[0]?.day ?? 'z').localeCompare(b.reasons[0]?.day ?? 'z') || a.matter.client.localeCompare(b.matter.client));
}
