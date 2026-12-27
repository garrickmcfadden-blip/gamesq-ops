import { localDay } from './calendar-day';
import { directoryTasks } from './directory-tasks';
import { buildMatterHistory, filterHistory, type HistoryEntry } from './matter-history';
import { isOpenMatter } from './open-matter';
import type { Matter, MissionControlSeed } from './types';

type Inputs = Pick<MissionControlSeed, 'activity' | 'milestones' | 'waitingOn' | 'tasks'>;
export type HandoffSource = HistoryEntry & { day: string };

function documentStatus(marked: boolean | undefined, timestamp: string | undefined, today: string) {
  // A receipt or order date cannot establish completeness. A stale date after
  // clearing a checkbox is also insufficient to establish a completed step.
  if (!marked) return { label: 'Unconfirmed' };
  if (!timestamp) return { label: 'Marked complete · Date unknown' };
  const day = localDay(timestamp.slice(0, 10));
  if (!day || day > today) return { label: 'Check completion date' };
  return { label: 'Marked complete', day };
}

export function buildHandoff(matter: Matter, { activity, milestones, waitingOn, tasks }: Inputs, today: string) {
  const belongs = (item: { matterId: string }) => item.matterId === matter.id;
  const milestone = milestones.find(belongs);
  const requests = waitingOn.filter(belongs);
  const next = directoryTasks(tasks.filter(belongs), today).get(matter.id);
  const notes = matter.notes.filter(n => n.id && !n.id.startsWith('note-') && n.body.trim());
  const saved = activity.filter(a => belongs(a) && a.id && !a.id.startsWith('activity-') && a.summary.trim());

  // Use the same log labels and local timestamps as History. Preserve two entries
  // from each source so a burst of call logs cannot hide a corrected file note.
  const entries = buildMatterHistory({ ...matter, notes }, {
    activity: saved, tasks: [], events: [], milestones: [],
  }).filter(entry => entry.type === 'Notes' || entry.type === 'Activity');
  const dated = entries.filter((entry): entry is HandoffSource => !!entry.day && entry.day <= today);
  const sorted = filterHistory(dated, today).visible;
  const counts = { Notes: 0, Activity: 0 };
  const sources = sorted.filter((entry): entry is HandoffSource =>
    !!entry.day && (entry.type === 'Notes' || entry.type === 'Activity') && ++counts[entry.type] <= 2);

  const showDocuments = matter.stage === 'Treatment' || matter.stage === 'Demand' ||
    milestone?.recordsFirstOrderedAt || milestone?.recordsReceivedAt ||
    milestone?.medicalRecordsComplete || milestone?.medicalBillsComplete;
  return {
    owner: matter.owner.trim() || 'Unassigned',
    canAdd: !!matter.id && isOpenMatter(matter),
    next, requests, sources,
    otherDates: entries.length - dated.length,
    documents: showDocuments ? {
      records: documentStatus(milestone?.medicalRecordsComplete, milestone?.medicalRecordsCompleteAt, today),
      bills: documentStatus(milestone?.medicalBillsComplete, milestone?.medicalBillsCompleteAt, today),
    } : undefined,
  };
}
