import { dayGap, localDay } from './calendar-day';
import { isOpenMatter } from './open-matter';
import { readRequestDate, requestDays } from './request-age';
import type { MissionControlSeed, Task } from './types';

type Sources = Pick<MissionControlSeed, 'matters' | 'milestones' | 'contacts' | 'waitingOn'>;
type Provider = { name: string; requests: { subject: string; next: string; requestedOn?: string }[] };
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

export type RequestRow = {
  id: string;
  matterId: string;
  owner: string;
  client: string;
  claim: string;
  provider: string;
  subject: string;
  next: string;
  age: string;
  days?: number;
  firstOrder?: string;
  recordsComplete: boolean;
  billsComplete: boolean;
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
    if (provider && subject) {
      const { day } = readRequestDate(waiting.age);
      provider.requests.push({ subject, next: waiting.next?.trim() || '', ...(day && { requestedOn: day }) });
    }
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
  const activeById = new Map(active.map(m => [m.id,m]));
  const byMatter = providerIndex(data, new Set(activeById.keys()));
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
  // A waiting item survives a file-wide completion flag until the team
  // reconciles it. Never borrow a date or provider from another waiting item.
  const requests: RequestRow[] = [];
  const unmatched: RequestRow[] = [];
  for (const waiting of data.waitingOn) {
    const matter = activeById.get(waiting.matterId);
    if (!matter || !waiting.id) continue;
    const responsible = matter.owner?.trim() || 'Unassigned';
    if (owner && owner !== responsible) continue;
    const milestone = markers.get(matter.id);
    const first = milestone?.recordsFirstOrderedAt;
    const firstOrder = first && localDay(first) ? first.slice(0,10) : undefined;
    const provider = byMatter.get(matter.id)?.get(nameKey(waiting.waitingOn) || '');
    const list = provider ? requests : unmatched;
    list.push({
      id: waiting.id, matterId: matter.id, owner: responsible, client: matter.client,
      claim: matter.claimNumber || matter.title, firstOrder,
      provider: provider?.name || waiting.waitingOn?.trim() || 'Recipient missing',
      subject: waiting.subject?.trim() || 'Subject missing', next: waiting.next?.trim() || '',
      age: waiting.age, days: requestDays(waiting.age,today),
      recordsComplete: milestone?.medicalRecordsComplete === true,
      billsComplete: milestone?.medicalBillsComplete === true,
    });
  }
  for (const list of [requests, unmatched]) list.sort((a,b) =>
    (b.days ?? -1) - (a.days ?? -1) || a.provider.localeCompare(b.provider) ||
    a.client.localeCompare(b.client) || a.id.localeCompare(b.id));
  return { ...groups, requests, unmatched, activeCount: active.length, scopeCount, completeCount, owners: [...owners].sort((a,b) => a.localeCompare(b)) };
}

// Counts here represent individual requests. File age uses the separate list above.
export function requestGroups(rows: RequestRow[], threshold: number, query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/);
  const groups: Record<AgeGroup | 'all',RequestRow[]> = { all: [], over: [], within: [], unknown: [] };
  for (const row of rows) {
    const text = [row.client, row.claim, row.subject, row.provider, row.owner].join(' ').toLowerCase();
    if (!terms.every(term => text.includes(term))) continue;
    groups.all.push(row);
    const group = row.days === undefined ? 'unknown' : row.days > threshold ? 'over' : 'within';
    groups[group].push(row);
  }
  return groups;
}

export function requestTaskTitle(row: Pick<RequestRow, 'provider' | 'subject'>) {
  return 'Follow up with ' + row.provider + ' about ' + row.subject;
}

// Waiting items have no task foreign key. Show exact same-file title matches
// as a way to check the work. They cannot establish receipt or completion.
export function requestTaskMatches(requests: RequestRow[], tasks: Task[]) {
  const byFile = new Map<string, Map<string, Task[]>>();
  for (const task of tasks) {
    if (!task.id || !task.matterId || !['open','in_progress','waiting'].includes(task.status)) continue;
    const titles = byFile.get(task.matterId) ?? new Map<string, Task[]>();
    const rows = titles.get(task.title) ?? [];
    rows.push(task);
    titles.set(task.title, rows);
    byFile.set(task.matterId, titles);
  }
  const matches = new Map<string, Task[]>();
  for (const row of requests) {
    const rows = byFile.get(row.matterId)?.get(requestTaskTitle(row));
    if (rows?.length) matches.set(row.id, rows);
  }
  return matches;
}
