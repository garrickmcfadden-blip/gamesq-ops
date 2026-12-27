import { localDay } from './calendar-day';
import { parseCommunication } from './communication-entry';
import { touchLabels, touchText, type TouchKind } from './daily-brief';
import type { ActivityItem } from './types';

export type ContactParty = 'Client' | 'Carrier' | 'Provider' | 'Other';
export type ContactEntry = {
  source: ActivityItem;
  label: string;
  party?: ContactParty;
  detail?: string;
  outcome?: TouchKind;
  inbound?: boolean;
};
export type ContactDay = {
  day: string;
  entries: ContactEntry[];
  warning?: string;
};
export type ContactMetric = TouchKind | 'clientInbound';
const kinds = Object.keys(touchLabels) as TouchKind[];

// The optional party marker belongs at the start of the user's summary, after
// the structured direction, channel and date. Never infer a party from prose.
function message(entry: ActivityItem, parsed: { label: string; day: string }): ContactEntry {
  const prefix = parsed.label + ' · ' + parsed.day + ' · ';
  const note = entry.summary.slice(prefix.length);
  const tag = /^\[(Client|Carrier|Provider|Other)\](?: |$)/.exec(note);
  return {
    source: entry, label: parsed.label, inbound: parsed.label.startsWith('Inbound '),
    party: tag?.[1] as ContactParty | undefined,
    detail: tag ? note.slice(tag[0].length) : note,
  };
}

function contactDay(day: string, entries: ContactEntry[]): ContactDay {
  // Day-only reports have no reliable ordering within the day. Group by type
  // and then by stable row ID so reversed fetches display the same evidence.
  entries.sort((a, b) => Number(!!b.outcome) - Number(!!a.outcome) ||
    a.label.localeCompare(b.label) || a.source.id.localeCompare(b.source.id));
  const attempt = entries.some(e => e.outcome === 'attempted');
  const incoming = entries.some(e => e.inbound && (!e.party || e.party === 'Client'));
  let warning: string | undefined;
  if (attempt && incoming) {
    warning = 'An incoming entry and an attempt share this date. Their order is unknown.';
  } else if (attempt && entries.some(e => e.outcome === 'reached')) {
    warning = 'A conversation and an attempt share this date. Their order is unknown.';
  } else if (entries.length > 1) {
    warning = 'Same date. The log does not establish a link or sequence.';
  }
  return { day, entries, warning };
}

export function buildContactTimeline(activity: readonly ActivityItem[], matterId: string, today: string) {
  const latest: Partial<Record<ContactMetric, string>> = {};
  const grouped = new Map<string, ContactEntry[]>();
  const review: { source: ActivityItem; reason: string }[] = [];
  const valid = !!matterId && !!today && localDay(today) === today;
  for (const source of activity) {
    if (!valid || source.matterId !== matterId || !source.id || source.id.startsWith('activity-')) continue;
    const { summary, type } = source;
    const parsed = parseCommunication(source);
    const outcome = type === 'note' && kinds.find(kind => summary.startsWith(touchLabels[kind]));
    if (!parsed && !outcome && type !== 'call' && type !== 'email' &&
        !(type === 'note' && /^(Inbound|Outbound) (call|email|text)\b/.test(summary))) continue;

    const day = parsed?.day ?? (outcome ? localDay(summary.slice(-10)) : undefined);
    if (!day || (outcome && touchText(outcome, day) !== summary)) {
      review.push({ source, reason: 'Check the actual date and entry format.' });
      continue;
    }
    if (day > today) {
      review.push({ source, reason: 'The reported date is in the future.' });
      continue;
    }
    const logged = localDay(source.createdAt);
    if (logged && logged > today) {
      review.push({ source, reason: 'The log timestamp is in the future.' });
      continue;
    }
    let item: ContactEntry;
    if (outcome) {
      item = { source, outcome, label: touchLabels[outcome], party: outcome === 'sent' ? 'Carrier' : 'Client' };
    } else if (parsed) {
      item = message(source, parsed);
    } else continue;
    const rows = grouped.get(day) ?? [];
    rows.push(item);
    grouped.set(day, rows);
  }
  const days = Array.from(grouped, ([day, entries]) => contactDay(day, entries))
    .sort((a, b) => b.day.localeCompare(a.day));
  for (const group of days) {
    for (const entry of group.entries) {
      if (entry.outcome) latest[entry.outcome] ??= group.day;
      if (entry.inbound && entry.party === 'Client') latest.clientInbound ??= group.day;
    }
  }
  review.sort((a, b) => a.source.id.localeCompare(b.source.id));
  return { valid, latest, days, review };
}
