import { readPages } from './read-pages';
import { isRecordId } from './create-verified';
import { recentHistory } from './daily-brief';
import { reviewFacts } from './file-review';
import { completionSource } from './file-check';
import { supabase } from './supabase';
import { taskColumns } from './task-saves';

// One explicit check, four narrow reads under the current user's existing access.
// No private matter notes, financial records, contact details or writes are needed.
export async function readFileReview(id:string,today:string,signal:AbortSignal) {
  if (!isRecordId(id)) throw Error('Check file identifier');
  const [matters,dates,events,tasks]=await Promise.all([
    readPages((start,end)=>supabase.from('matters')
      .select('id,client_name,title,claim_number,incident_date,archived,owner,status,stage,statute_date,next_action',{count:'exact'})
      .eq('id',id).order('id').range(start,end).abortSignal(signal),r=>r.id),
    readPages((start,end)=>supabase.from('matter_milestones')
      .select('matter_id,demand_sent_at,complaint_filed_at,settlement_reached_at,client_check_sent_at,discovery_responses_due_at,trial_date,mediation_scheduled_at,mediation_completed_at',{count:'exact'})
      .eq('matter_id',id).order('matter_id').range(start,end).abortSignal(signal),r=>r.matter_id),
    readPages((start,end)=>supabase.from('activity_log')
      .select('id,matter_id,activity_type,summary,created_at',{count:'exact'})
      .eq('matter_id',id).eq('activity_type','note').order('id').range(start,end).abortSignal(signal),r=>r.id),
    readPages((start,end)=>supabase.from('tasks')
      .select(taskColumns,{count:'exact'}).eq('matter_id',id).order('id').range(start,end).abortSignal(signal),r=>r.id),
  ]);
  const m=matters[0],d=dates[0];
  if (matters.length!==1 || m.id!==id || m.archived!==false || !m.client_name || !m.title || !m.status ||
    dates.length>1 || d && d.matter_id!==id || tasks.some(t=>t.matter_id!==id) ||
    events.some(e=>e.matter_id!==id || e.activity_type!=='note' || typeof e.summary!=='string')) throw Error('Could not verify this file');
  const contacts=events.map(e=>({
    id:e.id, matterId:e.matter_id, type:e.activity_type, summary:e.summary, createdAt:e.created_at,
  }));
  const history=recentHistory(contacts,today).get(id) || {};
  return reviewFacts({
    id,client:m.client_name,title:m.title,claimNumber:m.claim_number,incidentDate:m.incident_date,
    archived:m.archived,status:m.status,stage:m.stage,owner:m.owner??'',statute:m.statute_date,nextAction:m.next_action??'',
  },history,tasks.map(t=>({
    id:t.id,matterId:t.matter_id,title:t.title,owner:t.owner,due:t.due_at??'No due date',priority:t.priority,status:t.status,
  })),d && {
    matterId:id,demandSentAt:d.demand_sent_at,complaintFiledAt:d.complaint_filed_at,
    settlementReachedAt:d.settlement_reached_at,clientCheckSentAt:d.client_check_sent_at,
    discoveryResponsesDueAt:d.discovery_responses_due_at,trialDate:d.trial_date,
    mediationScheduledAt:d.mediation_scheduled_at,mediationCompletedAt:d.mediation_completed_at,
  }, completionSource(contacts,id,history.reached));
}
