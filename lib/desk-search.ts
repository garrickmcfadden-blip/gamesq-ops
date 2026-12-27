import { localDay } from './calendar-day';
import type { Contact, Matter, Task } from './types';

export function searchKey(text = '') {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});
const roles: Record<Contact['role'], string> = {
  client: 'Client', adjuster: 'Adjuster', provider: 'Provider', defense_counsel: 'Defense counsel',
  court: 'Court', witness: 'Witness', other: 'Contact',
};
const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');
const phoneKey = (key: string) => key.replace(/^1(?=\d{10}$)/, '');

type Kind = 'claim' | 'phone' | 'email' | 'client' | 'contact' | 'title' | 'task' | 'date' | 'year';
type Field = { kind: Kind; key: string; reason: string; address?: string };
type Entry = {
  key: string; matterId: string; taskId?: string; client: string; label: string;
  description: string; fields: Field[];
};

// Build only from the visible workspace snapshot. Keep contact fields separate so
// a phone suffix and the start of another field can never form a single match.
export function buildDeskIndex(matters: readonly Matter[], contacts: readonly Contact[], tasks: readonly Task[]) {
  const files = new Map<string, Entry>();
  const entries: Entry[] = [];
  for (const m of matters) {
    if (m.archived) continue;
    const client = searchKey(m.client);
    const title = searchKey(m.title), claim = searchKey(m.claimNumber);
    const fields: Field[] = [{ kind: 'client', key: client, reason: 'Client name' }];
    if (claim) fields.push({ kind: 'claim', key: claim, reason: 'Claim number' });
    if (title) fields.push({ kind: 'title', key: title, reason: 'Matter title' });
    const day = localDay(m.incidentDate);
    const date = day && dateFormat.format(new Date(day + 'T00:00:00Z'));
    if (day && date) {
      fields.push({ kind: 'date', key: searchKey(day), reason: 'Crash date' },
        { kind: 'date', key: searchKey(date), reason: 'Crash date' },
        { kind: 'year', key: day.slice(0, 4), reason: 'Crash year' });
    }
    const description = join(date ? 'Crash ' + date : 'Crash date missing',
      m.claimNumber && 'Claim ' + m.claimNumber, m.stage, m.status,
      title !== client && title !== client + claim ? m.title : '');
    const entry = { key: 'file-' + m.id, matterId: m.id, client, label: m.client, fields, description };
    files.set(m.id, entry);
    entries.push(entry);
    addContact(entry, 'Adjuster', m.adjusterName, m.adjusterPhone);
  }
  for (const c of contacts) {
    const entry = c.matterId && files.get(c.matterId);
    if (entry) addContact(entry, roles[c.role] || 'Contact', c.name, c.phone, c.email);
  }
  for (const task of tasks) {
    const file = files.get(task.matterId);
    if (!file || task.status === 'done') continue;
    entries.push({
      key: file.key + '-task-' + task.id, taskId: task.id, matterId: task.matterId, client: file.client,
      label: task.title, description: join(file.label, file.description),
      fields: [{ kind: 'task', key: searchKey(task.title), reason: join('Open task', task.owner) }],
    });
  }
  return entries;
}

function addContact(entry: Entry, role: string, name?: string, phone?: string, email?: string) {
  const contact = name && searchKey(name) !== entry.client ? name : '';
  if (contact) entry.fields.push({ kind: 'contact', key: searchKey(contact), reason: join(role, contact) });
  // Identify the related person without showing extra addresses or full numbers in a list.
  if (phone) {
    const key = searchKey(phone);
    const ending = key.match(/\d{4}$/)?.[0];
    entry.fields.push({ kind: 'phone', key, reason: join(role + ' phone', contact, ending && 'ending ' + ending) });
  }
  if (email) entry.fields.push({ kind: 'email', key: searchKey(email), address: email.trim().toLowerCase(),
    reason: join(role + ' email', contact) });
}

function term(text: string) {
  const key = searchKey(text);
  // Preserve the month/day boundary, including January 12 versus November 2.
  const us = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  const date = us ? us[3] + us[1].padStart(2, '0') + us[2].padStart(2, '0') : key;
  return { key, date, raw: text.toLowerCase() };
}

// Exact identifiers take precedence even over a client whose entire name matches.
// Never use alphabetical order to decide that two equally strong hits are distinct.
const exact = { claim: 100, phone: 100, email: 100, client: 90, contact: 80, date: 75, title: 70, task: 65, year: 60 };
const partial = { claim: 45, phone: 45, email: 45, client: 50, contact: 40, title: 30, task: 25 };

function match(field: Field, query: ReturnType<typeof term>) {
  const { kind, key } = field;
  if (kind === 'date' || kind === 'year') return key === query.date ? exact[kind] : 0;
  if (kind === 'email') {
    if (field.address === query.raw) return exact.email;
    const found = query.raw.includes('@') ? field.address?.includes(query.raw) : key.includes(query.key);
    return found ? partial.email : 0;
  }
  if (kind === 'phone' && phoneKey(key) === phoneKey(query.key)) return exact.phone;
  if (key === query.key) return exact[kind];
  if (kind === 'client' && key.startsWith(query.key)) return 55;
  return key.includes(query.key) ? partial[kind] : 0;
}

export function searchDesk(entries: readonly Entry[], text: string) {
  const raw = text.trim();
  const query = term(raw);
  const hits: (Omit<Entry, 'fields' | 'client'> & { score: number; reason: string })[] = [];
  if (raw && !query.key) return hits;

  // Combine a client name with one intact clue in either order. Don't scatter
  // parts of a formatted number across unrelated people or fields.
  const pairs: { name: string; clue: ReturnType<typeof term> }[] = [];
  // Don't expand a long paste into a quadratic number of characters.
  for (const space of raw.length <= 256 ? raw.matchAll(/\s+/g) : []) {
    const left = term(raw.slice(0, space.index));
    const right = term(raw.slice(space.index + space[0].length));
    if (!left.key || !right.key) continue;
    if (/\p{L}/u.test(left.key)) pairs.push({ name: left.key, clue: right });
    if (/\p{L}/u.test(right.key)) pairs.push({ name: right.key, clue: left });
  }

  for (const entry of entries) {
    const { fields, client, ...result } = entry;
    if (!query.key) {
      if (!entry.taskId) hits.push({ ...result, score: 0, reason: '' });
      continue;
    }
    let score = 0, reason = '';
    for (const field of fields) {
      const rank = match(field, query);
      if (rank > score) {
        score = rank;
        reason = rank === exact.claim && field.kind === 'claim' ? 'Exact claim' : field.reason;
      }
    }
    for (const { name, clue } of pairs) {
      if (!client.includes(name)) continue;
      for (const field of fields) {
        if (field.kind === 'client') continue;
        const strength = match(field, clue);
        if (!strength) continue;
        // Keep a complete name or identifier ahead of an incidental split.
        const rank = strength === exact[field.kind] ? 80 + strength / 10 : strength - 1;
        if (rank > score && score < exact.client) {
          score = rank;
          reason = field.reason;
        }
      }
    }
    if (score) hits.push({ ...result, score, reason });
  }
  return hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}
