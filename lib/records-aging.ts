import { dayGap, localDay } from './calendar-day';
import { isOpenMatter } from './open-matter';
import type { MissionControlSeed } from './types';

type Sources = Pick<MissionControlSeed, 'matters' | 'milestones' | 'contacts' | 'waitingOn'>;
type Provider = { name: string; requests: { subject: string; next: string }[] };
export type RecordsRow = {
  matterId: string;
  client: string;
  claim: string;
  owner: string;
  next: string;
  recordsComplete: boolean;
  billsComplete: boolean;
  day?: string;
  days?: number;
  dateIssue?: 'missing' | 'invalid' | 'future';
  providers: Provider[];
};

export const defaultOrderDays = 21;
export type AgeGroup = 'over' | 'within' | 'unknown';

function nameKey(name?: string) {
  return name?.trim().replace(/\s+/g, ' ').toLowerCase();
}

// The existing waiting list names a recipient, without a provider ID. Never
// attach a request using a partial name, a phone number, or another case.
function providerIndex({ contacts, waitingOn }: Sources, eligible: Set<string>) {
  const index = new Map<string, Map<string, Provider>>();
  for (const contact of contacts) {
    if (!contact.matterId || !eligible.has(contact.matterId) || contact.role !== 'provider') continue;
    const key = nameKey(contact.name);
    if (!key) continue;
    const providers = index.get(contact.matterId) ?? new Map<string, Provider>();
    if (!providers.has(key)) providers.set(key, { name: contact.name.trim(), requests: [] });
    index.set(contact.matterId, providers);
  }
  for (const waiting of waitingOn) {
    const provider = index.get(waiting.matterId)?.get(nameKey(waiting.waitingOn) || '');
    const subject = waiting.subject?.trim();
    if (provider && subject) provider.requests.push({ subject, next: waiting.next?.trim() || '' });
  }
  return index;
}

// The first order is a calendar day in the milestone editor. A receipt,
// a new note, and a waiting item's display age have no effect on that day.
export function recordsAging(data: Sources, today: string, threshold = defaultOrderDays, owner = '') {
  if (!today || localDay(today) !== today || !Number.isSafeInteger(threshold) || threshold < 0) return;
  const groups: Record<AgeGroup, RecordsRow[]> = { over: [], within: [], unknown: [] };
  const active = data.matters.filter(m => m.id && isOpenMatter(m));
  const markers = new Map(data.milestones.map(m => [m.matterId, m]));
  const byMatter = providerIndex(data, new Set(active.map(m => m.id)));
  const owners = new Set<string>();
  let completeCount = 0;
  let scopeCount = 0;
  for (const matter of active) {
    const responsible = matter.owner?.trim() || 'Unassigned';
    owners.add(responsible);
    if (owner && owner !== responsible) continue;
    scopeCount++;
    const milestone = markers.get(matter.id);
    const recordsComplete = milestone?.medicalRecordsComplete === true;
    const billsComplete = milestone?.medicalBillsComplete === true;
    if (recordsComplete && billsComplete) {
      completeCount++;
      continue;
    }
    const first = milestone?.recordsFirstOrderedAt;
    const day = first && localDay(first) ? first.slice(0, 10) : undefined;
    const days = day && day <= today ? dayGap(day, today) : undefined;
    const group = days === undefined ? 'unknown' : days > threshold ? 'over' : 'within';
    const providers = Array.from(byMatter.get(matter.id)?.values() ?? []);
    providers.sort((a,b) => Number(!!b.requests.length) - Number(!!a.requests.length) || a.name.localeCompare(b.name));
    groups[group].push({
      matterId: matter.id, client: matter.client, claim: matter.claimNumber || matter.title,
      owner: responsible, next: matter.nextAction?.trim() || '', recordsComplete, billsComplete, providers,
      day, days, dateIssue: !first ? 'missing' : !day ? 'invalid' : day > today ? 'future' : undefined,
    });
  }
  for (const rows of Object.values(groups)) {
    rows.sort((a,b) => (b.days ?? -1) - (a.days ?? -1) || a.client.localeCompare(b.client) || a.matterId.localeCompare(b.matterId));
  }
  return { ...groups, activeCount: active.length, scopeCount, completeCount, owners: [...owners].sort((a,b) => a.localeCompare(b)) };
}
