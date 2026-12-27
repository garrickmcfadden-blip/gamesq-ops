import { dayGap, localDay } from './calendar-day';
import { buildBrief } from './daily-brief';
import type { KPIThresholds } from './settings';
import type { MissionControlSeed, Matter } from './types';

export const groups = [
  ['payment', 'Client payments'],
  ['waiting', 'Waiting on others'],
  ['proof', 'Records & bills'],
  ['intake', 'Calls & retainers'],
  ['carrier', 'Carrier updates'],
  ['demand', 'Demand follow-up'],
] as const;
export type Group = typeof groups[number][0];
export type ReadinessItem = {
  matter: Matter;
  evidence: string;
  action: string;
  since?: string;
  gaps: string[];
};
export type ReadinessData = Pick<MissionControlSeed,'matters'|'milestones'|'activity'|'waitingOn'> & {
  contacts?: MissionControlSeed['contacts'];
  thresholds: KPIThresholds;
};

// A recorded step can justify follow-up. A blank field is only an unknown.
// Keep simultaneous obstacles visible across groups, once per matter within each.
export function readiness(data: ReadinessData, today: string) {
  const {matters,milestones,activity,waitingOn,thresholds} = data;
  const result: Record<Group, ReadinessItem[]> = {
    payment: [], waiting: [], proof: [], intake: [], carrier: [], demand: [],
  };
  const dates = new Map(milestones.map(m => [m.matterId,m]));
  const requests = new Map<string,string[]>();
  for (const row of waitingOn) {
    const description = [row.subject, row.waitingOn, row.next].filter(t => t?.trim()).join(' · ');
    if (!description) continue;
    const list = requests.get(row.matterId) ?? [];
    list.push(description);
    requests.set(row.matterId,list);
  }
  const past = (v?:string) => {
    const day = localDay(v?.slice(0,10));
    return day && day <= today ? day : undefined;
  };
  const elapsed = (v: string, days:number) => dayGap(v,today) >= days;
  for (const row of buildBrief(matters, milestones, activity, [], today, thresholds.demandWithoutOfferDays, [], {contacts:data.contacts??[],waitingOn})) {
    const {matter,history,carrier} = row;
    const m = dates.get(matter.id);
    const add = (group:Group, evidence:string, action:string, since?:string, gaps:string[]=[]) =>
      result[group].push({matter,evidence,action,since,gaps});
    const items = requests.get(matter.id);
    if (items?.length) add('waiting',items[0],'Verify the request and its current status.',undefined, items.slice(1));
    if (past(m?.clientCheckSentAt)) continue;
    const funds = past(m?.settlementCheckReceivedAt);
    const settled = past(m?.settlementReachedAt);
    const sentPapers = past(m?.settlementPaperworkSentAt);
    const papers = past(m?.settlementPaperworkReceivedAt);
    if (funds || settled || sentPapers || papers || matter.stage === 'Resolution') {
      if (funds) add('payment','Settlement check received','Verify deductions and whether the client’s check was sent.', funds);
      else if (sentPapers) add('payment','Paperwork sent','Check funding. Receipt of the settlement check is unconfirmed.', sentPapers);
      else if (papers) add('payment','Paperwork received','Verify signatures and return of the paperwork.', papers);
      else if (settled) add('payment','Settlement recorded','Verify paperwork, funding and the promised client update.', settled);
      else add('payment','Resolution stage only','Verify whether a settlement or payment is pending.');
      continue;
    }
    const signed = past(m?.retainerSignedAt);
    const sent = past(m?.retainerSentAt);
    const demand = past(m?.demandSentAt);
    const offer = past(m?.firstOfferAt);
    if (!signed && (matter.stage === 'Intake' || sent)) {
      const first = matter.stage === 'Intake' && !history.reached;
      const gaps = first && sent ? [history.attempted ? 'Attempt logged. First conversation unconfirmed.' : 'First conversation unconfirmed.'] : [];
      if (sent) add('intake','Retainer sent', elapsed(sent,thresholds.unsignedRetainerDays)
        ? 'Follow up on the signature and any questions about costs.' : 'Signature unconfirmed. Check the agreed follow-up.', sent,gaps);
      else if (first) add('intake',history.attempted ? 'Contact attempted' : 'First conversation unconfirmed',
        'Verify the callback and who will explain the options.',history.attempted || past(m?.leadCreatedAt));
      else add('intake','Conversation recorded','Confirm the agreed next step. Retainer status is unknown.',history.reached);
    }
    const checks=row.receipt?.conflicts;
    if(checks?.length) {
      const items=checks.map(c=>c.provider+' · '+c.subject);
      add('proof','Check open request against completion marks','Verify the source before relying on the checked categories.',undefined,items);
    }
    if (offer) continue;
    if (demand) {
      if (elapsed(demand,thresholds.demandWithoutOfferDays)) add('demand','Demand sent',
        'Verify the response and any terms. No first offer is recorded.', demand);
      continue;
    }
    if (matter.stage !== 'Treatment' && matter.stage !== 'Demand') continue;
    const records = m?.medicalRecordsComplete === true;
    const bills = m?.medicalBillsComplete === true;
    const ordered = past(m?.recordsFirstOrderedAt);
    const received = past(m?.recordsReceivedAt);
    if (!checks?.length && records && bills) {
      add('demand','Records and bills marked complete','Check treatment status and decide whether a demand is appropriate.',
        [past(m?.medicalRecordsCompleteAt),past(m?.medicalBillsCompleteAt)].sort().filter(Boolean).pop());
    } else if(!checks?.length) {
      const detail = records ? 'Records complete. Verify bills.' : bills ? 'Bills complete. Verify records.' : 'Verify records and bills separately.';
      add('proof', received ? 'Receipt recorded' : ordered ? 'Records ordered' : 'No dated order or receipt',detail,received || ordered);
    }
    if (matter.stage === 'Treatment') {
      const letter = past(m?.letterOfRepSentAt);
      const anchor = carrier || letter || signed;
      if (!anchor || elapsed(anchor,14)) add('carrier', carrier ? 'Last carrier update' : letter ? 'Representation letter sent' : signed ? 'Retainer signed' : 'Update history unknown',
        carrier ? 'Check for new evidence before deciding on an update.' : 'Confirm the last update and whether anything new warrants one.',anchor);
    }
  }
  for (const [group] of groups) {
    result[group].sort((a,b)=>(a.since || 'z').localeCompare(b.since || 'z') || a.matter.client.localeCompare(b.matter.client));
  }
  return result;
}
