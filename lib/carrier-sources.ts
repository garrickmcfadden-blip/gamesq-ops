import { localDay } from './calendar-day';
import { careLabels, parseCareActivity } from './care-review';
import { parseCommunication } from './communication-entry';
import { touchLabels, touchText, type TouchKind } from './daily-brief';
import type { ActivityItem, Matter } from './types';

type CarrierSource = {
  id: string;
  kind: string;
  body: string;
  loggedDay?: string;
  reportedDay?: string;
  relation: 'later' | 'same' | 'earlier' | 'unknown';
};

function reported(item: ActivityItem, today: string) {
  const message = parseCommunication(item);
  if (message && message.day <= today) return { kind: message.label, reportedDay: message.day };
  if (item.type === 'note') {
    const day = item.summary.slice(-10);
    if (day && localDay(day) === day && day <= today) {
      const touch = (Object.keys(touchLabels) as TouchKind[]).find(k => item.summary === touchText(k, day));
      if (touch) return { kind: touchLabels[touch], reportedDay: day };
    }
    const care = parseCareActivity(item, today);
    // A scheduled date is a plan, not evidence the visit took place.
    if (care) return { kind: careLabels[care.kind], reportedDay: care.asOf };
    return { kind: 'Activity note' };
  }
  return { kind: item.type ? item.type[0].toUpperCase() + item.type.slice(1) : 'Activity' };
}

// This compares when evidence was logged with the reported carrier date.
// Neither the log time nor the entry itself proves what the carrier received.
export function carrierSources(
  matter: Matter, activity: ActivityItem[], today: string, carrierDay?: string,
): CarrierSource[] {
  if (!matter.id?.trim()) return [];
  const through = today && localDay(today) === today ? today : '';
  const baseline = carrierDay && localDay(carrierDay) === carrierDay && carrierDay <= through ? carrierDay : undefined;
  const rows: { source: CarrierSource; instant?: number }[] = [];

  function add(entry: Pick<CarrierSource, 'id' | 'kind' | 'body' | 'reportedDay'>, loggedAt?: string) {
    const day = localDay(loggedAt);
    const loggedDay = day && day <= through ? day : undefined;
    const relation = !baseline || !loggedDay ? 'unknown'
      : loggedDay === baseline ? 'same' : loggedDay > baseline ? 'later' : 'earlier';
    const instant = loggedDay && loggedAt && loggedAt.length > 10
      ? Date.parse(loggedAt.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')) : undefined;
    rows.push({ source: { ...entry, loggedDay, relation }, instant });
  }

  for (const note of matter.notes) {
    if (note.matterId !== matter.id || !note.id?.trim() || note.id.startsWith('note-') || !note.body?.trim()) continue;
    add({ id: 'note-' + note.id, kind: 'Matter note', body: note.body }, note.createdAt);
  }
  for (const item of activity) {
    if (item.matterId !== matter.id || !item.id?.trim() || item.id.startsWith('activity-') || !item.summary?.trim()) continue;
    add({ id: 'activity-' + item.id, body: item.summary, ...reported(item, through) }, item.createdAt);
  }
  // Day-only entries follow timed logs for display. A stable key breaks ties,
  // without claiming that one reported event happened before another.
  rows.sort((a, b) => {
    const days = (b.source.loggedDay || '').localeCompare(a.source.loggedDay || '');
    if (days) return days;
    if (a.instant !== b.instant) return (b.instant ?? -Infinity) - (a.instant ?? -Infinity);
    return a.source.id.localeCompare(b.source.id);
  });
  return rows.map(row => row.source);
}
