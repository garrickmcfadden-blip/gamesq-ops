import { localDay } from './calendar-day';
import type { ActivityItem } from './types';

export const communicationTypes = { email: 'email', call: 'call', text: 'note' } as const;
export type Channel = keyof typeof communicationTypes;
export type Direction = 'Inbound' | 'Outbound';
export type Communication = { matterId: string; type: 'email' | 'call' | 'note'; summary: string };

export function communicationEntry(matterId: string, channel: Channel, direction: Direction | '', day: string, note: string, today: string): Communication | undefined {
  if (!matterId || !Object.hasOwn(communicationTypes, channel) || !['Inbound', 'Outbound'].includes(direction) ||
    !day || localDay(day) !== day || !today || localDay(today) !== today || day > today || note.length > 280) return;
  const text = note.trim().replace(/\s+/g, ' ');
  return { matterId, type: communicationTypes[channel],
    summary: direction + ' ' + channel + ' · ' + day + (text ? ' · ' + text : '') };
}

// This is a reported day, independent of the stored log timestamp and check-in cadence.
export function parseCommunication(item: Pick<ActivityItem, 'type' | 'summary'>) {
  const match = /^(Inbound|Outbound) (email|call|text) · (\d{4}-\d{2}-\d{2})(?: · (.{1,280}))?$/.exec(item.summary);
  if (!match || communicationTypes[match[2] as Channel] !== item.type || !localDay(match[3])) return;
  return { day: match[3], label: match[1] + ' ' + match[2] };
}

// A same-day entry is worth reviewing even when the order of events and caller are unknown.
export function latestInboundSinceAttempt(
  activity: readonly ActivityItem[], matterId: string, attempt: string | undefined, today: string,
): { day: string; label: string } | undefined {
  if (!matterId || !attempt || !today || localDay(attempt) !== attempt || localDay(today) !== today || attempt > today) return;
  let latest: { day: string; label: string } | undefined;
  for (const item of activity) {
    if (item.matterId !== matterId || !item.id || item.id.startsWith('activity-')) continue;
    const entry = parseCommunication(item);
    if (!entry?.label.startsWith('Inbound ') || entry.day < attempt || entry.day > today) continue;
    // Only explicit non-client tags exclude an entry. Preserve the check for legacy messages.
    const detail = item.summary.slice((entry.label+' · '+entry.day+' · ').length);
    if (/^\[(Carrier|Provider|Other)\](?: |$)/.test(detail)) continue;
    const client = /^\[Client\](?: |$)/.test(detail);
    const next = client ? { ...entry, label:entry.label+' from client' } : entry;
    if (!latest || entry.day > latest.day || (client && entry.day===latest.day && !latest.label.endsWith(' from client'))) latest = next;
  }
  return latest;
}

export type RecordedEmailDates = { matterId: string; days: ReadonlySet<string> };
export function recordedEmailDates(activity: readonly ActivityItem[], matterId: string): RecordedEmailDates {
  const days = new Set<string>();
  for (const item of activity) {
    if (item.matterId !== matterId || item.type !== 'email') continue;
    const communication = parseCommunication(item);
    if (communication) days.add(communication.day);
  }
  return { matterId, days };
}

const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const weekdays = 'sun mon tue wed thu fri sat'.split(' ');
export function parseMailDate(value: string) {
  // Accept only an explicit numeric UTC offset. Do not let Date.parse guess a zone or roll an invalid day.
  const parts = /^(?:(Mon|Tue|Wed|Thu|Fri|Sat|Sun),\s+)?(\d{1,2})\s+([a-z]{3})\s+(\d{4})\s+([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\s+([+-])(\d{2})([0-5]\d)(?:\s+\([a-z]{1,8}\))?$/i.exec(value.trim());
  if (!parts) return;
  const [, weekday, date, month, year, hour, minute, second, sign, hours, minutes] = parts;
  const offset = Number(hours) * 60 + Number(minutes);
  if (offset > 840 || (sign === '-' && !offset) || Number(year) < 1900) return;
  const day = [year, String(months.indexOf(month.toLowerCase()) + 1).padStart(2, '0'), date.padStart(2, '0')].join('-');
  if (!localDay(day) || (weekday && weekdays[new Date(day).getUTCDay()] !== weekday.toLowerCase())) return;
  const zone = sign + hours + ':' + minutes;
  const local = localDay(day + 'T' + hour + ':' + minute + ':' + (second || '00') + zone);
  if (local && localDay(local) === local) return { day, zone, local };
}

// Inspect a bounded prefix as bytes. Decode only the Date field, never the subject, body or attachments.
export async function readMailDate(file: Pick<File, 'name' | 'slice'>) {
  if (!/\.eml$/i.test(file.name)) return;
  const data = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  let field: string | undefined;
  let continuation = false;
  const decoder = new TextDecoder();
  for (let start = 0; start < data.length;) {
    const lf = data.indexOf(10, start);
    if (lf < 0) return;
    const end = data[lf - 1] === 13 ? lf - 1 : lf;
    if (start === end) return field ? parseMailDate(field) : undefined;
    const line = data.subarray(start, end);
    if (line.includes(13) || line.includes(0)) return;
    if (line[0] === 32 || line[0] === 9) {
      if (continuation) field += ' ' + decoder.decode(line).trim();
    } else {
      const colon = line.indexOf(58);
      if (colon < 1 || !line.subarray(0, colon).every(n => n >= 33 && n <= 126)) return;
      continuation = colon === 4 && (line[0] | 32) === 100 && (line[1] | 32) === 97 &&
        (line[2] | 32) === 116 && (line[3] | 32) === 101;
      if (continuation) {
        if (field !== undefined) return;
        field = decoder.decode(line.subarray(5));
      }
    }
    if (field && field.length > 200) return;
    start = lf + 1;
  }
}

export type MailDateReview = {
  dates: { day: string; count: number }[];
  unreadable: number;
  future: number;
};

// Process files sequentially. Keep only local days and counts for this review.
export async function reviewMailDates(files: readonly Pick<File, 'name' | 'slice'>[], today: string, signal?: AbortSignal): Promise<MailDateReview | undefined> {
  if (!today || localDay(today) !== today) return;
  const counts = new Map<string, number>();
  let unreadable = 0;
  let future = 0;
  for (const file of files) {
    if (signal?.aborted) return;
    const day = (await readMailDate(file).catch(() => undefined))?.local;
    if (!day) unreadable++;
    else if (day > today) future++;
    else counts.set(day, (counts.get(day) || 0) + 1);
  }
  if (signal?.aborted) return;
  const dates = Array.from(counts, ([day, count]) => ({ day, count }));
  dates.sort((a, b) => b.day.localeCompare(a.day));
  return { dates, unreadable, future };
}

// Recompute matches from current activity after a save or refresh without rereading files.
export function compareMailDates(review: MailDateReview, recorded: RecordedEmailDates) {
  const gaps = review.dates.filter(({ day }) => !recorded.days.has(day));
  const matches = review.dates.filter(({ day }) => recorded.days.has(day));
  return { gaps, matches };
}
