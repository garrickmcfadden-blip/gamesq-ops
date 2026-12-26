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
