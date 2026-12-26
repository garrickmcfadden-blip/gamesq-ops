import { parseCommunication } from './communication-entry';
import { localDay } from './calendar-day';
import { touchLabels, touchText, type TouchKind } from './daily-brief';
import type { Matter, MatterMilestone, MissionControlSeed } from './types';

type Sources = Pick<MissionControlSeed, 'activity' | 'tasks' | 'events' | 'milestones'>;
export const historyTypes = ['Activity', 'Notes', 'Milestones', 'Tasks', 'Events', 'Status'] as const;
export type HistoryType = typeof historyTypes[number];
export type HistoryEntry = {
  id: string;
  type: HistoryType;
  label: string;
  summary: string;
  detail?: string;
  day?: string;
  instant?: number;
  timing: string;
  communication?: boolean;
};

// The milestone editor writes these as calendar days, even if returned as midnight timestamps.
const milestoneFields = [
  ['leadCreatedAt', 'Lead created'],
  ['letterOfRepSentAt', 'Letter of representation sent'],
  ['adjusterNotice2WeekAt', '2-week adjuster notice'],
  ['adjusterNotice30DayAt', '30-day adjuster notice'],
  ['adjusterNotice60DayAt', '60-day adjuster notice'],
  ['adjusterNotice90DayAt', '90-day adjuster notice'],
  ['retainerSentAt', 'Retainer sent'],
  ['retainerSignedAt', 'Retainer signed'],
  ['recordsFirstOrderedAt', 'Records first ordered'],
  ['recordsReceivedAt', 'Records received'],
  ['demandSentAt', 'Demand sent'],
  ['firstOfferAt', 'First offer'],
  ['defendantAnswerReceivedAt', 'Defendant answer received'],
  ['disclosureStatementSentAt', 'Disclosure statement sent'],
  ['firstDiscoverySentAt', 'First discovery sent'],
  ['complaintFiledAt', 'Complaint filed'],
  ['serviceCompletedAt', 'Service completed'],
  ['discoveryResponsesDueAt', 'Discovery responses', 'Due'],
  ['depositionsCompletedAt', 'Depositions completed'],
  ['mediationScheduledAt', 'Mediation', 'Scheduled'],
  ['mediationCompletedAt', 'Mediation completed'],
  ['trialDate', 'Trial', 'Scheduled'],
  ['settlementReachedAt', 'Settlement reached'],
  ['settlementPaperworkReceivedAt', 'Settlement paperwork received'],
  ['settlementPaperworkSentAt', 'Settlement paperwork sent back'],
  ['settlementCheckReceivedAt', 'Settlement check received'],
  ['clientCheckSentAt', 'Client check sent'],
] as const satisfies readonly [keyof MatterMilestone, string, string?][];

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const dateLabel = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

export function historyDate(day?: string) {
  return day ? dateLabel.format(new Date(day + 'T00:00:00Z')) : 'Undated';
}

function when(value: string | undefined, role: string, calendarOnly = false) {
  if (!value || value === 'No due date') {
    return { timing: role === 'Due' ? 'No due date' : role + ' date unknown' };
  }
  const day = localDay(value);
  if (!day) return { timing: role + ' date unclear · ' + value };
  if (calendarOnly || value.length === 10) return { day: value.slice(0, 10), timing: role };
  const instant = Date.parse(value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'));
  return { day, instant, timing: role + ' ' + clock.format(instant) };
}

export function buildMatterHistory(matter: Matter, { tasks, events, activity, milestones }: Sources) {
  const entries: HistoryEntry[] = [];
  const belongs = (row: { matterId?: string }) => row.matterId === matter.id;
  for (const note of matter.notes.filter(belongs)) {
    entries.push({ id: 'note-' + note.id, type: 'Notes', label: 'Matter note', summary: note.body || 'No text recorded',
      ...when(note.createdAt, 'Created') });
  }
  for (const item of activity.filter(belongs)) {
    const communication = parseCommunication(item);
    const day = localDay(item.summary?.slice(-10));
    const touch = item.type === 'note' && day && (Object.keys(touchLabels) as TouchKind[])
      .find(kind => item.summary === touchText(kind, day));
    // Group by the log timestamp. A completed conversation can have a different reported day.
    entries.push({ id: 'activity-' + item.id, type: 'Activity',
      communication: !!communication || !!touch || item.type === 'call' || item.type === 'email',
      label: communication?.label ?? (touch ? (touch === 'sent' ? 'Carrier update' : 'Client contact') : item.type === 'note' ? 'Activity note' : item.type),
      summary: item.summary || 'No summary recorded', ...when(item.createdAt, 'Logged') });
  }
  for (const task of tasks.filter(belongs)) {
    entries.push({ id: 'task-' + task.id, type: 'Tasks', label: 'Task', summary: task.title || 'Untitled task',
      detail: [task.owner, task.status?.replace('_', ' '), task.priority && task.priority + ' priority'].filter(Boolean).join(' · '),
      ...when(task.due, 'Due') });
  }
  for (const event of events.filter(belongs)) {
    entries.push({ id: 'event-' + event.id, type: 'Events', label: 'Event', summary: event.title || 'Untitled event',
      detail: event.type, ...when(event.startsAt, 'Scheduled') });
  }

  // No status change log exists. Keep this snapshot separate from creation or archive dates.
  entries.push({ id: 'status', type: 'Status', label: 'Current status',
    summary: [matter.stage, matter.status, matter.archived && 'Archived'].filter(Boolean).join(' · ') || 'Status unknown',
    timing: 'Change date unknown', detail: matter.lastActivity && 'Last activity · ' + matter.lastActivity });
  if (matter.createdAt) entries.push({ id: 'created', type: 'Status', label: 'Matter', summary: 'Matter created', ...when(matter.createdAt, 'Created') });
  if (matter.archivedAt) entries.push({ id: 'archived', type: 'Status', label: 'Matter', summary: 'Matter archived', ...when(matter.archivedAt, 'Archived') });

  function milestone(id: string, title: string, date?: string, role = 'Recorded date') {
    if (date) entries.push({ id, type: 'Milestones', label: 'Milestone', summary: title, ...when(date, role, true) });
  }
  milestone('incidentDate', 'Incident', matter.incidentDate);
  milestone('statute', 'Statute date', matter.statute, 'Deadline');
  const dates = milestones.find(belongs);
  if (dates) {
    for (const [key, title, role] of milestoneFields) milestone(key, title, dates[key], role);
    for (const [key, title] of [['medicalRecordsComplete', 'Medical records'], ['medicalBillsComplete', 'Medical bills']] as const) {
      if (dates[key]) entries.push({ id: key, type: 'Milestones', label: 'Milestone',
        summary: title + ' marked complete', ...when(dates[`${key}At`], 'Confirmed') });
    }
  }
  return entries;
}

export const dateFilters = ['All dates', 'Through today', 'Future', 'Undated'] as const;
export type DateFilter = typeof dateFilters[number];
export type TypeFilter = 'All types' | 'Communications' | HistoryType;

export function filterHistory(entries: HistoryEntry[], today: string, query = '', type: TypeFilter = 'All types', range: DateFilter = 'All dates') {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const bucket = (item: HistoryEntry) => !item.day ? 3 : item.day > today ? 2 : 1;
  const counts = [0, 0, 0, 0];
  const visible = entries.filter(item => {
    if (type === 'Communications' ? !item.communication : type !== 'All types' && type !== item.type) return false;
    if (words.length) {
      const text = [item.type, item.label, item.timing, item.summary, item.detail, item.day, historyDate(item.day)].join(' ').toLowerCase();
      if (!words.every(word => text.includes(word))) return false;
    }
    counts[0]++;
    counts[bucket(item)]++;
    return range === 'All dates' || range === dateFilters[bucket(item)];
  });
  // Recent work first, future dates nearest first, undated items last.
  visible.sort((a, b) => {
    const section = bucket(a) - bucket(b);
    if (section || !a.day || !b.day) return section;
    const direction = bucket(a) === 2 ? 1 : -1;
    if (a.day !== b.day) return direction * a.day.localeCompare(b.day);
    if (a.instant === undefined || b.instant === undefined) return Number(b.instant !== undefined) - Number(a.instant !== undefined);
    return direction * (a.instant - b.instant);
  });
  return { visible, counts };
}
