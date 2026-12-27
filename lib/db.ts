import { readPages } from './read-pages';
import { sameWaitingFields, type WaitingFields } from './request-age';
import { localDay } from './calendar-day';
import { createVerified, isRecordId, matchingRow, parseMoneyAmount } from './create-verified';
import { intakeEntry, intakeReceipt, type MatterIntake } from './intake-receipt';
import { supabase } from '@/lib/supabase';
import { StaleTask, taskColumns, taskKey, taskPlanPatch, verifiedTaskRows } from '@/lib/task-saves';
import { isOpenMatter } from './open-matter';
import { ActivityItem, Contact, EventItem, Matter, MatterMilestone, MoneyItem, Task, WaitingItem } from '@/lib/types';

// Leave missing display fields empty for the review controls. The database's
// defaults for new files do not establish the facts on an older file.
function textField(value: unknown) {
  return typeof value === 'string' ? value : '';
}

const wholeUSD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 });
const fractionalUSD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function currency(value: unknown) {
  // Intl alone coerces blank strings to zero and rounds excess decimals.
  // Reuse the input rules so incomplete rows stay out of recorded totals.
  if (value == null) return '';
  if (typeof value !== 'string' && typeof value !== 'number') return 'Check value';
  const amount = parseMoneyAmount(String(value));
  if (amount === null) return '';
  if (amount === undefined) return 'Check value';
  return (Number.isInteger(amount) ? wholeUSD : fractionalUSD).format(amount);
}

function eventTime(value?: string) {
  if (!value) return '';
  if (!localDay(value)) return 'Check date';
  if (value.length === 10) return new Date(value + 'T12:00:00Z').toLocaleDateString([], { timeZone: 'UTC' });
  const instant = value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00');
  return new Date(instant).toLocaleString([], { month: 'numeric', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function numericCurrency(value?: string) {
  const amount = parseMoneyAmount(value);
  if (amount === undefined) throw new Error('Check the amount.');
  return amount;
}

function confirmWrite(result: { data: unknown; error: unknown }, expected: Record<string, unknown>) {
  if (result.error || !matchingRow(result.data, expected)) throw new Error('The change could not be verified.');
}

export async function fetchMatters(): Promise<Matter[]> {
  const data = await readPages((start, end) => supabase.from('matters').select('*', { count: 'exact' })
    .order('created_at', { ascending: false }).order('id').range(start, end), row => row.id);
  const matterIds = data.map((row) => row.id);
  const notesMap = new Map<string, Matter['notes']>();
  // Keep each filtered request short enough for normal URL limits.
  for (let offset = 0; offset < matterIds.length; offset += 80) {
    const batch = matterIds.slice(offset, offset + 80);
    const notesData = await readPages((start, end) => supabase.from('matter_notes')
      .select('id, matter_id, body, created_at', { count: 'exact' }).in('matter_id', batch)
      .order('created_at', { ascending: false }).order('id').range(start, end), note => note.id);
    (notesData ?? []).forEach((note) => {
      const bucket = notesMap.get(note.matter_id) ?? [];
      bucket.push({ id: note.id, matterId: note.matter_id, body: textField(note.body), createdAt: note.created_at ?? undefined });
      notesMap.set(note.matter_id, bucket);
    });
  }
  return data.map((row) => ({
    id: row.id,
    title: textField(row.title),
    client: textField(row.client_name),
    claimNumber: row.claim_number ?? undefined,
    adjusterName: row.adjuster_name ?? undefined,
    adjusterPhone: row.adjuster_phone ?? undefined,
    stage: row.stage ?? '',
    priority: row.priority ?? '',
    status: textField(row.status),
    owner: textField(row.owner),
    lastActivity: textField(row.last_activity),
    nextAction: textField(row.next_action),
    blocker: row.blocker ?? undefined,
    value: currency(row.projected_value),
    incidentDate: row.incident_date ?? '',
    statute: row.statute_date ?? '',
    sourceType: row.source_type ?? undefined,
    sourceDetail: row.source_detail ?? undefined,
    campaign: row.campaign ?? undefined,
    archived: row.archived ?? false,
    archivedAt: row.archived_at ?? undefined,
    createdAt: row.created_at ?? undefined,
    notes: notesMap.get(row.id) ?? [],
  }));
}

export async function fetchContacts(): Promise<Contact[]> {
  const data = await readPages((start, end) => supabase.from('contacts').select('*', { count: 'exact' })
    .order('created_at', { ascending: false }).order('id').range(start, end), row => row.id);
  return data.map((row) => ({
    id: row.id, matterId: row.matter_id ?? undefined, name: textField(row.name),
    role: row.role ?? '', phone: row.phone ?? undefined, email: row.email ?? undefined,
  }));
}

export async function fetchTasks(): Promise<Task[]> {
  const data = await readPages((start, end) => supabase.from('tasks').select('*', { count: 'exact' })
    .order('created_at', { ascending: false }).order('id').range(start, end), row => row.id);
  return data.map((row) => ({
    id: row.id, matterId: row.matter_id, title: textField(row.title), owner: textField(row.owner),
    due: row.due_at ?? 'No due date', priority: row.priority ?? '', status: row.status ?? '',
  }));
}

export async function fetchWaitingItems(): Promise<WaitingItem[]> {
  const data = await readPages((start, end) => supabase.from('waiting_items').select('*', { count: 'exact' })
    .order('created_at', { ascending: false }).order('id').range(start, end), row => row.id);
  return data.map((row) => ({
    id: row.id, matterId: row.matter_id, subject: textField(row.subject),
    waitingOn: textField(row.waiting_on), age: textField(row.age_label), next: textField(row.next_step),
  }));
}

export async function fetchEvents(): Promise<EventItem[]> {
  const data = await readPages((start, end) => supabase.from('events').select('*', { count: 'exact' })
    .order('starts_at', { ascending: true }).order('id').range(start, end), row => row.id);
  return (data ?? []).map((row) => ({
    id: row.id,
    matterId: row.matter_id ?? undefined,
    time: eventTime(row.starts_at),
    startsAt: row.starts_at ?? undefined,
    title: textField(row.title),
    type: textField(row.kind),
  }));
}

export async function fetchMoneyItems(): Promise<MoneyItem[]> {
  const data = await readPages((start, end) => supabase.from('money_items').select('*', { count: 'exact' })
    .order('updated_at', { ascending: false }).order('id').range(start, end), row => row.id);
  return data.map((row) => ({
    id: row.id, matterId: row.matter_id, status: textField(row.status),
    amount: currency(row.amount), next: textField(row.next_step),
  }));
}

export async function fetchActivity(): Promise<ActivityItem[]> {
  const data = await readPages((start, end) => supabase.from('activity_log').select('*', { count: 'exact' })
    .order('created_at', { ascending: false }).order('id').range(start, end), row => row.id);
  return data.map((row) => ({
    id: row.id, matterId: row.matter_id, createdAt: textField(row.created_at),
    type: row.activity_type ?? '', summary: textField(row.summary),
  }));
}

export async function updateMatterRecord(matterId: string, updates: Partial<Matter>) {
  if (!isRecordId(matterId) || (updates.id !== undefined && updates.id !== matterId)) throw new Error('Check the matter ID.');
  const payload: Record<string, unknown> = {};
  if (updates.nextAction !== undefined) payload.next_action = updates.nextAction;
  if (updates.blocker !== undefined) payload.blocker = updates.blocker || null;
  if (updates.status !== undefined) payload.status = updates.status;
  if (updates.stage !== undefined) payload.stage = updates.stage;
  if (updates.priority !== undefined) payload.priority = updates.priority;
  if (updates.owner !== undefined) payload.owner = updates.owner;
  if (updates.lastActivity !== undefined) payload.last_activity = updates.lastActivity;
  if (updates.incidentDate !== undefined) payload.incident_date = updates.incidentDate || null;
  if (updates.statute !== undefined) payload.statute_date = updates.statute || null;
  if (updates.claimNumber !== undefined) payload.claim_number = updates.claimNumber || null;
  if (updates.adjusterName !== undefined) payload.adjuster_name = updates.adjusterName || null;
  if (updates.adjusterPhone !== undefined) payload.adjuster_phone = updates.adjusterPhone || null;
  if (updates.value !== undefined) payload.projected_value = numericCurrency(updates.value);
  if (updates.sourceType !== undefined) payload.source_type = updates.sourceType || null;
  if (updates.sourceDetail !== undefined) payload.source_detail = updates.sourceDetail || null;
  if (updates.campaign !== undefined) payload.campaign = updates.campaign || null;
  if (updates.archived !== undefined) payload.archived = updates.archived;
  if (updates.archivedAt !== undefined) payload.archived_at = updates.archivedAt || null;
  if (updates.archived === false) payload.archived_at = null;
  if (!Object.keys(payload).length) throw new Error('Check the matter changes.');
  const expected = { id: matterId, ...payload };
  const result = await supabase.from('matters').update(payload).eq('id', matterId).select(Object.keys(expected).join(','));
  confirmWrite(result, expected);
}

export async function fetchTaskRecord(taskId: string): Promise<Task> {
  const { data, error } = await supabase.from('tasks').select(taskColumns).eq('id', taskId);
  if (error) throw error;
  return verifiedTaskRows(data, taskId);
}

// Check the full prior snapshot, then guard the mutation against a concurrent
// date, assignment or status change. Never place the task description in a URL.
async function assertCurrentTask(before:Task) {
  taskKey(before);
  const current=await fetchTaskRecord(before.id);
  if (taskKey(current)!==taskKey(before)) throw new StaleTask(current);
}

export async function updateTaskRecord(taskId: string, status: Task['status'], before: Task): Promise<Task> {
  if (before.id !== taskId) throw new Error('Task identity changed.');
  const expected = { ...before, status };
  taskKey(expected);
  await assertCurrentTask(before);
  const request=supabase.from('tasks').update({status}).eq('id',taskId)
    .eq('matter_id',before.matterId).eq('status',before.status)
    .eq('owner',before.owner).eq('priority',before.priority);
  const {data,error}=await (before.due==='No due date' ? request.is('due_at',null) : request.eq('due_at',before.due)).select(taskColumns);
  if (error) throw error;
  if (data?.length===0) throw new StaleTask(await fetchTaskRecord(taskId));
  verifiedTaskRows(data, taskId, expected);
  const after = await fetchTaskRecord(taskId);
  if (taskKey(after) !== taskKey(expected)) throw new Error('Task update readback did not match.');
  return after;
}

export async function updateTaskPlanRecord(before: Task, expected: Task, begin: () => Promise<void>): Promise<Task> {
  const patch = taskPlanPatch(before, expected);
  const [file, row] = await Promise.all([
    supabase.from('matters').select('id,status,archived').eq('id', before.matterId),
    supabase.from('tasks').select(taskColumns).eq('id', before.id),
  ]);
  const matter = file.data?.[0];
  if (file.error || file.data?.length !== 1 || matter?.id !== before.matterId ||
      typeof matter.status !== 'string' || !matter.status.trim() || matter.archived !== false ||
      !isOpenMatter(matter) || row.error) throw new Error('Open file or task could not be verified.');
  // Older rows may have a null owner. Display this like the empty string, but
  // preserve the actual value for the conditional update.
  const nullOwner = row.data?.length === 1 && row.data[0]?.owner === null;
  const current = verifiedTaskRows(nullOwner ? [{ ...row.data![0], owner: '' }] : row.data, before.id);
  if (taskKey(current) !== taskKey(before)) throw new StaleTask(current);

  await begin();
  // As with status changes, compare the title in memory only. The request
  // never writes it and both receipts must still match the original title.
  let request = supabase.from('tasks').update(patch).eq('id', before.id)
    .eq('matter_id', before.matterId).eq('status', before.status).eq('priority', before.priority);
  request = nullOwner ? request.is('owner', null) : request.eq('owner', before.owner);
  request = before.due === 'No due date' ? request.is('due_at', null) : request.eq('due_at', before.due);
  const { data, error } = await request.select(taskColumns);
  if (error) throw error;
  if (data?.length === 0) throw new StaleTask(await fetchTaskRecord(before.id));
  verifiedTaskRows(data, before.id, expected);
  const saved = await fetchTaskRecord(before.id);
  if (taskKey(saved) !== taskKey(expected)) throw new Error('Task plan readback did not match.');
  return saved;
}

export async function createTaskRecord(task: Task): Promise<Task> {
  taskKey(task);
  const { data, error } = await supabase.from('tasks').insert({
    id: task.id, matter_id: task.matterId, title: task.title, owner: task.owner,
    due_at: task.due === 'No due date' ? null : task.due, priority: task.priority, status: task.status,
  }).select(taskColumns);
  if (error) throw error;
  verifiedTaskRows(data, task.id, task);
  const after = await fetchTaskRecord(task.id);
  if (taskKey(after) !== taskKey(task)) throw new Error('Task creation readback did not match.');
  return after;
}

export async function createMatterRecord(input: MatterIntake) {
  const entry = intakeEntry(input);
  const fields = [...Object.keys(entry), 'archived', 'created_at'].join(',');
  try {
    const { data, error } = await supabase.from('matters').insert(entry).select(fields);
    const saved = !error && intakeReceipt(data, entry);
    if (saved) return saved;
  } catch { /* The insert may have committed before the response was lost. */ }

  // A retry can hit the original primary key. Only confirm that exact draft.
  try {
    const { data, error } = await supabase.from('matters').select(fields).eq('id', entry.id);
    const saved = !error && intakeReceipt(data, entry);
    if (saved) return saved;
  } catch { /* Keep private backend details out of the error message. */ }
  throw new Error('The saved matter could not be verified.');
}

export async function createContactRecord(input: { id: string; matterId: string; name: string; role: Contact['role']; phone?: string; email?: string }) {
  if (!input.name.trim() || !['client', 'adjuster', 'provider', 'defense_counsel', 'court', 'witness', 'other'].includes(input.role)) {
    throw new Error('Check the contact name and role.');
  }
  return createVerified(supabase, 'contacts', {
    id: input.id,
    matter_id: input.matterId,
    name: input.name,
    role: input.role,
    phone: input.phone || null,
    email: input.email || null,
  });
}

export async function createWaitingItemRecord(input: { id: string; matterId: string; subject: string; waitingOn: string; age?: string; next?: string }) {
  if (!input.subject.trim() || typeof input.waitingOn !== 'string') throw new Error('Check the waiting item.');
  return createVerified(supabase, 'waiting_items', {
    id: input.id,
    matter_id: input.matterId,
    subject: input.subject,
    waiting_on: input.waitingOn,
    age_label: input.age || null,
    next_step: input.next || null,
  });
}

// A dated operational entry only. Never write an attorney assessment into the shared feed.
export async function saveTouch(matterId: string, summary: string, type: ActivityItem['type'] = 'note'): Promise<ActivityItem> {
  const id = crypto.randomUUID();
  const { data, error } = await supabase.from('activity_log')
    .insert({ id, matter_id: matterId, activity_type: type, summary })
    .select('id,matter_id,activity_type,summary,created_at');
  const row = data?.[0];
  if (error || data?.length !== 1 || row?.id !== id || row?.matter_id !== matterId ||
      row?.activity_type !== type || row?.summary !== summary || !row?.created_at) {
    throw new Error('Unconfirmed activity');
  }
  return { id, matterId, type, summary, createdAt: row.created_at };
}

export async function createMoneyItemRecord(input: { id: string; matterId: string; status: string; amount?: string; next?: string }) {
  if (!input.status.trim()) throw new Error('Check the payment status.');
  return createVerified(supabase, 'money_items', {
    id: input.id,
    matter_id: input.matterId,
    status: input.status,
    amount: numericCurrency(input.amount),
    next_step: input.next || null,
  });
}

export async function createMatterNoteRecord(input: { id: string; matterId: string; body: string }) {
  const fields = 'id, matter_id, body, created_at';
  function verify(data?: {id:string; matter_id:string; body:string; created_at?:string} | null) {
    if (!data || data.id !== input.id || data.matter_id !== input.matterId || data.body !== input.body) {
      throw new Error('Could not verify note.');
    }
    return { id:data.id, matterId:data.matter_id, body:data.body, createdAt:data.created_at ?? undefined };
  }
  // One primary key per draft. An interrupted insert can succeed before its response is lost.
  try {
    const { data, error } = await supabase.from('matter_notes').insert({
      id:input.id, matter_id:input.matterId, body:input.body,
    }).select(fields).single();
    if (error) throw error;
    return verify(data);
  } catch {
    const { data, error } = await supabase.from('matter_notes').select(fields)
      .eq('id',input.id).eq('matter_id',input.matterId).single();
    if (error) throw error;
    return verify(data);
  }
}

export async function createEventRecord(input: { matterId?: string; title: string; kind: string; startsAt?: string }) {
  const { data, error } = await supabase.from('events').insert({
    matter_id: input.matterId || null,
    title: input.title,
    kind: input.kind,
    starts_at: input.startsAt || null,
  }).select('id,matter_id').single();
  if (error || !data?.id || data.matter_id !== (input.matterId || null)) throw new Error('Could not confirm the saved entry.');
  return data.id as string;
}

export async function upsertMatterMilestoneRecord(matterId: string, updates: Partial<MatterMilestone>) {
  if (!isRecordId(matterId) || (updates.matterId !== undefined && updates.matterId !== matterId)) throw new Error('Check the matter ID.');
  const payload: Record<string, unknown> = { matter_id: matterId };
  if (updates.leadCreatedAt !== undefined) payload.lead_created_at = updates.leadCreatedAt || null;
  if (updates.letterOfRepSentAt !== undefined) payload.letter_of_rep_sent_at = updates.letterOfRepSentAt || null;
  if (updates.adjusterNotice2WeekAt !== undefined) payload.adjuster_notice_2_week_at = updates.adjusterNotice2WeekAt || null;
  if (updates.adjusterNotice30DayAt !== undefined) payload.adjuster_notice_30_day_at = updates.adjusterNotice30DayAt || null;
  if (updates.adjusterNotice60DayAt !== undefined) payload.adjuster_notice_60_day_at = updates.adjusterNotice60DayAt || null;
  if (updates.adjusterNotice90DayAt !== undefined) payload.adjuster_notice_90_day_at = updates.adjusterNotice90DayAt || null;
  if (updates.retainerSentAt !== undefined) payload.retainer_sent_at = updates.retainerSentAt || null;
  if (updates.retainerSignedAt !== undefined) payload.retainer_signed_at = updates.retainerSignedAt || null;
  if (updates.recordsFirstOrderedAt !== undefined) payload.records_first_ordered_at = updates.recordsFirstOrderedAt || null;
  if (updates.recordsReceivedAt !== undefined) payload.records_received_at = updates.recordsReceivedAt || null;
  if (updates.medicalRecordsComplete !== undefined) payload.medical_records_complete = updates.medicalRecordsComplete;
  if (updates.medicalRecordsCompleteAt !== undefined) payload.medical_records_complete_at = updates.medicalRecordsCompleteAt || null;
  if (updates.medicalBillsComplete !== undefined) payload.medical_bills_complete = updates.medicalBillsComplete;
  if (updates.medicalBillsCompleteAt !== undefined) payload.medical_bills_complete_at = updates.medicalBillsCompleteAt || null;
  if (updates.demandSentAt !== undefined) payload.demand_sent_at = updates.demandSentAt || null;
  if (updates.firstOfferAt !== undefined) payload.first_offer_at = updates.firstOfferAt || null;
  if (updates.defendantAnswerReceivedAt !== undefined) payload.defendant_answer_received_at = updates.defendantAnswerReceivedAt || null;
  if (updates.disclosureStatementSentAt !== undefined) payload.disclosure_statement_sent_at = updates.disclosureStatementSentAt || null;
  if (updates.firstDiscoverySentAt !== undefined) payload.first_discovery_sent_at = updates.firstDiscoverySentAt || null;
  if (updates.complaintFiledAt !== undefined) payload.complaint_filed_at = updates.complaintFiledAt || null;
  if (updates.serviceCompletedAt !== undefined) payload.service_completed_at = updates.serviceCompletedAt || null;
  if (updates.discoveryResponsesDueAt !== undefined) payload.discovery_responses_due_at = updates.discoveryResponsesDueAt || null;
  if (updates.depositionsCompletedAt !== undefined) payload.depositions_completed_at = updates.depositionsCompletedAt || null;
  if (updates.mediationScheduledAt !== undefined) payload.mediation_scheduled_at = updates.mediationScheduledAt || null;
  if (updates.mediationCompletedAt !== undefined) payload.mediation_completed_at = updates.mediationCompletedAt || null;
  if (updates.trialDate !== undefined) payload.trial_date = updates.trialDate || null;
  if (updates.settlementReachedAt !== undefined) payload.settlement_reached_at = updates.settlementReachedAt || null;
  if (updates.settlementPaperworkReceivedAt !== undefined) payload.settlement_paperwork_received_at = updates.settlementPaperworkReceivedAt || null;
  if (updates.settlementPaperworkSentAt !== undefined) payload.settlement_paperwork_sent_at = updates.settlementPaperworkSentAt || null;
  if (updates.settlementCheckReceivedAt !== undefined) payload.settlement_check_received_at = updates.settlementCheckReceivedAt || null;
  if (updates.clientCheckSentAt !== undefined) payload.client_check_sent_at = updates.clientCheckSentAt || null;
  if (Object.keys(payload).length === 1) throw new Error('Check the milestone changes.');
  const result = await supabase.from('matter_milestones').upsert(payload, { onConflict: 'matter_id' })
    .select(Object.keys(payload).join(','));
  confirmWrite(result, payload);
}

export async function fetchMatterMilestones(): Promise<MatterMilestone[]> {
  const data = await readPages((start, end) => supabase.from('matter_milestones').select('*', { count: 'exact' })
    .order('matter_id').range(start, end), row => row.matter_id);
  return (data ?? []).map((row) => ({
    matterId: row.matter_id,
    leadCreatedAt: row.lead_created_at ?? undefined,
    letterOfRepSentAt: row.letter_of_rep_sent_at ?? undefined,
    adjusterNotice2WeekAt: row.adjuster_notice_2_week_at ?? undefined,
    adjusterNotice30DayAt: row.adjuster_notice_30_day_at ?? undefined,
    adjusterNotice60DayAt: row.adjuster_notice_60_day_at ?? undefined,
    adjusterNotice90DayAt: row.adjuster_notice_90_day_at ?? undefined,
    retainerSentAt: row.retainer_sent_at ?? undefined,
    retainerSignedAt: row.retainer_signed_at ?? undefined,
    recordsFirstOrderedAt: row.records_first_ordered_at ?? undefined,
    recordsReceivedAt: row.records_received_at ?? undefined,
    medicalRecordsComplete: typeof row.medical_records_complete === 'boolean' ? row.medical_records_complete : undefined,
    medicalRecordsCompleteAt: row.medical_records_complete_at ?? undefined,
    medicalBillsComplete: typeof row.medical_bills_complete === 'boolean' ? row.medical_bills_complete : undefined,
    medicalBillsCompleteAt: row.medical_bills_complete_at ?? undefined,
    demandSentAt: row.demand_sent_at ?? undefined,
    firstOfferAt: row.first_offer_at ?? undefined,
    defendantAnswerReceivedAt: row.defendant_answer_received_at ?? undefined,
    disclosureStatementSentAt: row.disclosure_statement_sent_at ?? undefined,
    firstDiscoverySentAt: row.first_discovery_sent_at ?? undefined,
    complaintFiledAt: row.complaint_filed_at ?? undefined,
    serviceCompletedAt: row.service_completed_at ?? undefined,
    discoveryResponsesDueAt: row.discovery_responses_due_at ?? undefined,
    depositionsCompletedAt: row.depositions_completed_at ?? undefined,
    mediationScheduledAt: row.mediation_scheduled_at ?? undefined,
    mediationCompletedAt: row.mediation_completed_at ?? undefined,
    trialDate: row.trial_date ?? undefined,
    settlementReachedAt: row.settlement_reached_at ?? undefined,
    settlementPaperworkReceivedAt: row.settlement_paperwork_received_at ?? undefined,
    settlementPaperworkSentAt: row.settlement_paperwork_sent_at ?? undefined,
    settlementCheckReceivedAt: row.settlement_check_received_at ?? undefined,
    clientCheckSentAt: row.client_check_sent_at ?? undefined,
  }));
}

export async function fetchAppSettings() {
  const { data, error } = await supabase.from('app_settings').select('*');
  if (error) throw error;
  return data ?? [];
}

export async function upsertAppSetting(key: string, value: unknown) {
  const { error } = await supabase.from('app_settings').upsert({ key, value }, { onConflict: 'key' });
  if (error) throw error;
}

export async function deleteTaskRecord(before:Task) {
  await assertCurrentTask(before);
  const request=supabase.from('tasks').delete().eq('id',before.id).eq('matter_id',before.matterId)
    .eq('owner',before.owner).eq('status',before.status).eq('priority',before.priority);
  const {data,error}=await (before.due==='No due date'?request.is('due_at',null):request.eq('due_at',before.due)).select(taskColumns);
  if (error) throw error;
  verifiedTaskRows(data,before.id,before);
}

// Scope child writes to the file originally selected. Only events may exist
// without a file. Keep user-entered text out of filter URLs.
async function changeEntry(
  table: 'events' | 'waiting_items' | 'money_items' | 'matter_notes',
  id: string, matterId: string | undefined, change: 'delete' | Record<string, string | number | null>,
) {
  const unassigned = table === 'events' && matterId === undefined;
  if (!isRecordId(id) || (!unassigned && !isRecordId(matterId))) throw new Error('Check the entry and matter IDs.');
  const source = supabase.from(table);
  const query = (change === 'delete' ? source.delete() : source.update(change)).eq('id', id);
  const scoped = unassigned ? query.is('matter_id', null) : query.eq('matter_id', matterId);
  const expected = { id, matter_id: matterId ?? null, ...(change === 'delete' ? {} : change) };
  const result = await scoped.select(Object.keys(expected).join(','));
  confirmWrite(result, expected);
}

export async function deleteEventRecord(eventId: string, matterId: string | undefined) {
  await changeEntry('events', eventId, matterId, 'delete');
}

export async function deleteWaitingItemRecord(waitingItemId: string, matterId: string | undefined) {
  await changeEntry('waiting_items', waitingItemId, matterId, 'delete');
}

export async function deleteMoneyItemRecord(moneyItemId: string, matterId: string | undefined) {
  await changeEntry('money_items', moneyItemId, matterId, 'delete');
}

export async function deleteMatterNoteRecord(noteId: string, matterId: string | undefined) {
  await changeEntry('matter_notes', noteId, matterId, 'delete');
}

export async function updateEventRecord(eventId: string, input: { title: string; kind: string; startsAt?: string }, matterId: string | undefined) {
  if (!input.title.trim() || !input.kind.trim()) throw new Error('Check the event title and type.');
  await changeEntry('events', eventId, matterId, { title: input.title, kind: input.kind, starts_at: input.startsAt || null });
}

// Keep free text out of filter URLs. Compare the exact draft baseline in
// memory, then hold the row version through the conditional write. The
// existing updated_at column has a default but no automatic update trigger.
export async function updateWaitingItemRecord(before: WaitingItem, input: WaitingFields) {
  const { id, matterId } = before;
  if (!isRecordId(id) || !isRecordId(matterId) || !input.subject.trim() || typeof input.waitingOn !== 'string') {
    throw new Error('Check the waiting item.');
  }
  const identity = { id, matter_id: matterId };
  const columns = 'id,matter_id,subject,waiting_on,age_label,next_step,updated_at';
  const read = () => supabase.from('waiting_items').select(columns).eq('id', id).eq('matter_id', matterId);
  const { data, error } = await read();
  const row = matchingRow(data, identity);
  if (error || !row || typeof row.subject !== 'string' || typeof row.waiting_on !== 'string' ||
      (row.age_label !== null && typeof row.age_label !== 'string') ||
      (row.next_step !== null && typeof row.next_step !== 'string')) {
    throw new Error('The waiting item could not be verified.');
  }
  const current = { subject: row.subject, waitingOn: row.waiting_on, age: row.age_label ?? '', next: row.next_step ?? '' };
  if (sameWaitingFields(current, input)) return; // Explicit retry after a lost receipt.
  if (!sameWaitingFields(current, before)) throw new Error('The waiting item changed.');
  const version = row.updated_at;
  if (version != null && (typeof version !== 'string' || !localDay(version) ||
      !/[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:?\d{2})$/.test(version))) {
    throw new Error('The waiting item version could not be verified.');
  }
  const updated = new Date(Math.max(Date.now(), version ? Date.parse(version) + 1 : 0)).toISOString();
  const change = {
    subject: input.subject, waiting_on: input.waitingOn, age_label: input.age || null,
    next_step: input.next || null, updated_at: updated,
  };
  const request = supabase.from('waiting_items').update(change).eq('id', id).eq('matter_id', matterId);
  const result = await (version == null ? request.is('updated_at', null) : request.eq('updated_at', version)).select(columns);
  const expected = { ...identity, ...change };
  confirmWrite(result, expected);
  confirmWrite(await read(), expected);
}

export async function updateMoneyItemRecord(moneyItemId: string, input: { status: string; amount?: string; next?: string }, matterId: string | undefined) {
  if (!input.status.trim()) throw new Error('Check the payment status.');
  await changeEntry('money_items', moneyItemId, matterId, {
    status: input.status, amount: numericCurrency(input.amount), next_step: input.next || null,
  });
}
