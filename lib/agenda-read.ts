import { localDay } from './calendar-day';
import { listAgenda } from './agenda';
import { fetchEvents, fetchTasks } from './db';
import { readPages } from './read-pages';
import { supabase } from './supabase';

// Reuse the signed-in user's data access. No additional integration or stored credentials.
// Read only the relevant client and date fields. In particular, never fetch case notes.
export async function readTeamAgenda(today: string) {
  const dates = 'matter_id,defendant_answer_received_at,disclosure_statement_sent_at,first_discovery_sent_at,discovery_responses_due_at,mediation_scheduled_at,mediation_completed_at,trial_date';
  const [matters, milestones, tasks, events] = await Promise.all([
    readPages((start,end) => supabase.from('matters')
      .select('id,client_name,archived,statute_date', {count:'exact'})
      .order('id').range(start,end), row => row.id),
    readPages((start,end) => supabase.from('matter_milestones')
      .select(dates, {count:'exact'}).order('matter_id').range(start,end), row => row.matter_id),
    fetchTasks(), fetchEvents(),
  ]);
  // A malformed timestamp could disappear in both lists. Never report a match
  // when the underlying dated rows cannot be checked.
  function validate(value?: string | null) {
    if (value != null && !localDay(value)) throw new Error('Unrecognized team date.');
  }
  matters.forEach(m => validate(m.statute_date));
  milestones.forEach(m => {
    for (const [name,value] of Object.entries(m)) {
      if (name.endsWith('_at')) validate(value as string | null);
    }
  });
  tasks.forEach(t => { if (t.due !== 'No due date') validate(t.due); });
  events.forEach(e => validate(e.startsAt));
  return listAgenda(
    matters.map(m => ({id:m.id, client:m.client_name, archived:m.archived, statute:m.statute_date ?? ''})),
    milestones.map(m => ({
      matterId:m.matter_id, defendantAnswerReceivedAt:m.defendant_answer_received_at ?? undefined,
      disclosureStatementSentAt:m.disclosure_statement_sent_at ?? undefined,
      firstDiscoverySentAt:m.first_discovery_sent_at ?? undefined,
      discoveryResponsesDueAt:m.discovery_responses_due_at ?? undefined,
      mediationScheduledAt:m.mediation_scheduled_at ?? undefined,
      mediationCompletedAt:m.mediation_completed_at ?? undefined,
      trialDate:m.trial_date ?? undefined,
    })), tasks, events, today,
  );
}
