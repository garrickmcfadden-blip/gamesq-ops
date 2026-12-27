import { dayGap, localDay } from './calendar-day';
import { isOpenMatter } from './open-matter';
import type { Matter, MissionControlSeed } from './types';

type Sources = Pick<MissionControlSeed, 'contacts' | 'waitingOn' | 'milestones'>;
type Category = 'records' | 'bills';
type Review = {
  matterId: string;
  recordsComplete: boolean;
  billsComplete: boolean;
  firstOrderDay?: string;
  firstOrderDays?: number;
  dateIssue?: 'missing' | 'invalid' | 'future';
  conflicts: { id: string; provider: string; subject: string; next: string; categories: Category[] }[];
};

// As in records-aging, the recipient is a name, not a contact id. Do not
// match fragments, similar spellings, phone numbers or providers on other files.
function nameKey(name: string) {
  return name?.trim().replace(/\s+/g, ' ').toLowerCase();
}

// Only the request subject identifies what was sought. The next step can
// mention unrelated items. A match suggests a question, never proof of loss.
function categoriesFor(subject: string, recordsComplete: boolean, billsComplete: boolean) {
  const categories: Category[] = [];
  const text = subject.toLowerCase().replace(/\s+/g, ' ')
    .replace(/\b(?:billing|itemi[sz]ed) (?:statements?|records?|charges?|ledgers?)\b/g, 'bill')
    .replace(/\b(?:records? (?:release|authorization|custodian)|bill (?:reduction|payment))\b/g, '');
  if (recordsComplete && /\b(?:records?|notes|reports?|charts?|visit note|progress note|discharge summary|imaging results?)\b/.test(text)) {
    categories.push('records');
  }
  if (billsComplete && /\b(?:bills?|invoices?|cms[- ]?1500|ub[- ]?04)\b/.test(text)) categories.push('bills');
  return categories;
}

export function reviewReceipt(matter: Matter, data: Sources, today: string): Review | undefined {
  if (!matter.id?.trim() || !isOpenMatter(matter) || !['Treatment', 'Demand'].includes(matter.stage) ||
      !today || localDay(today) !== today) return;
  const marker = data.milestones.find(row => row.matterId === matter.id);
  const recordsComplete = marker?.medicalRecordsComplete === true;
  const billsComplete = marker?.medicalBillsComplete === true;
  const result: Review = { matterId: matter.id, recordsComplete, billsComplete, conflicts: [] };

  // This calendar day is file-wide. A waiting item's individual request date
  // has a separate clock and cannot establish this milestone or receipt.
  const first = marker?.recordsFirstOrderedAt;
  if (!first) result.dateIssue = 'missing';
  else if (!localDay(first)) result.dateIssue = 'invalid';
  else {
    result.firstOrderDay = first.slice(0, 10);
    if (result.firstOrderDay > today) result.dateIssue = 'future';
    else result.firstOrderDays = dayGap(result.firstOrderDay, today);
  }
  if (!recordsComplete && !billsComplete) return result;

  const providers = new Map<string, string>();
  for (const contact of data.contacts) {
    if (contact.matterId !== matter.id || contact.role !== 'provider') continue;
    const key = nameKey(contact.name);
    if (key && !providers.has(key)) providers.set(key, contact.name.trim());
  }
  for (const request of data.waitingOn) {
    if (request.matterId !== matter.id || !request.id?.trim()) continue;
    const provider = providers.get(nameKey(request.waitingOn));
    const subject = request.subject?.trim();
    if (!provider || !subject) continue;
    const categories = categoriesFor(subject, recordsComplete, billsComplete);
    if (categories.length) result.conflicts.push({
      id: request.id, provider, subject, next: request.next?.trim() || '', categories,
    });
  }
  result.conflicts.sort((a, b) => a.provider.localeCompare(b.provider) || a.id.localeCompare(b.id));
  return result;
}

function groupByFile<T extends {matterId?:string}>(items:T[]) {
  const result=new Map<string,T[]>();
  for(const item of items) {
    if(!item.matterId)continue;
    const rows=result.get(item.matterId)??[];
    rows.push(item);
    result.set(item.matterId,rows);
  }
  return result;
}

// Build once per queue. Only the selected matter's rows reach the matcher.
export function receiptIndex(matters:Matter[],data:Sources,today:string) {
  const contacts=groupByFile(data.contacts),requests=groupByFile(data.waitingOn),markers=groupByFile(data.milestones);
  const reviews=new Map<string,Review>();
  for(const matter of matters) {
    const review=reviewReceipt(matter,{
      milestones:markers.get(matter.id)??[],
      contacts:contacts.get(matter.id)??[],
      waitingOn:requests.get(matter.id)??[],
    },today);
    if(review)reviews.set(matter.id,review);
  }
  return reviews;
}
