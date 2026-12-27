import { localDay } from './calendar-day';
import { isRecordId, matchingRow, parseMoneyAmount } from './create-verified';
import type { Matter } from './types';

export interface MatterIntake {
  id: string;
  title: string;
  client: string;
  stage: Matter['stage'];
  priority: Matter['priority'];
  status: string;
  owner: string;
  nextAction: string;
  blocker?: string;
  projectedValue?: string;
  incidentDate?: string;
  statute?: string;
  claimNumber?: string;
  adjusterName?: string;
  adjusterPhone?: string;
}

// Snapshot the draft before the first request, preserving entered whitespace
// and distinguishing empty required strings from nullable optional columns.
export function intakeEntry(input: MatterIntake) {
  if (!isRecordId(input.id)) throw new Error('Check the matter ID.');
  if (typeof input.title !== 'string' || !input.title.trim() ||
      typeof input.client !== 'string' || !input.client.trim()) {
    throw new Error('Check the matter title and client name.');
  }
  if (!['Intake', 'Treatment', 'Demand', 'Litigation', 'Resolution'].includes(input.stage) ||
      !['critical', 'high', 'medium', 'low'].includes(input.priority) ||
      [input.owner, input.status, input.nextAction].some(value => typeof value !== 'string') ||
      [input.blocker, input.claimNumber, input.adjusterName, input.adjusterPhone]
        .some(value => value !== undefined && typeof value !== 'string')) {
    throw new Error('Check the matter details.');
  }
  for (const day of [input.incidentDate, input.statute]) {
    if (day !== undefined && day !== '' && (typeof day !== 'string' || localDay(day) !== day)) {
      throw new Error('Check the matter dates.');
    }
  }
  const amount = parseMoneyAmount(input.projectedValue);
  if (amount === undefined) throw new Error('Check the amount.');
  return {
    id: input.id,
    title: input.title,
    client_name: input.client,
    stage: input.stage,
    priority: input.priority,
    status: input.status,
    owner: input.owner,
    last_activity: 'Matter created in Mission Control',
    next_action: input.nextAction,
    blocker: input.blocker || null,
    projected_value: amount,
    incident_date: input.incidentDate || null,
    statute_date: input.statute || null,
    claim_number: input.claimNumber || null,
    adjuster_name: input.adjusterName || null,
    adjuster_phone: input.adjusterPhone || null,
    source_type: null,
    source_detail: null,
    campaign: null,
  };
}

type Entry = ReturnType<typeof intakeEntry>;
type Receipt = Omit<Entry, 'projected_value'> & {
  projected_value: number | string | null;
  archived: false;
  created_at?: string;
};

export function intakeReceipt(data: unknown, entry: Entry): Receipt | undefined {
  // The database defaults new matters to active. Never reopen an archived
  // matter in the local view when a previous insert is retried.
  const row = matchingRow(data, { ...entry, archived: false });
  if (!row || (row.created_at !== undefined && typeof row.created_at !== 'string')) return;
  return row as Receipt;
}
