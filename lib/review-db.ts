import { fetchTaskRecord } from './db';
import { supabase } from './supabase';
import { sameResponse, type ShiftStore } from './review-shift';
import { isOpenMatter } from './open-matter';

// All queries go through the already signed-in user's existing permissions.
export const reviewStorage: ShiftStore = {
  async read(matterId,taskId) {
    const [date, task, file] = await Promise.all([
      supabase.from('matter_milestones').select('matter_id,discovery_responses_due_at').eq('matter_id',matterId),
      fetchTaskRecord(taskId),
      supabase.from('matters').select('id,status,archived').eq('id',matterId),
    ]);
    const row = date.data?.[0];
    const matter = file.data?.[0];
    if (date.error || file.error || date.data?.length!==1 || file.data?.length!==1 ||
        matter?.id!==matterId || !isOpenMatter(matter) || row?.matter_id!==matterId ||
        typeof row.discovery_responses_due_at!=='string' || !row.discovery_responses_due_at ||
        task.matterId!==matterId || task.id!==taskId) {
      throw new Error('Review date could not be read.');
    }
    return { task, response:row.discovery_responses_due_at };
  },
  async changeResponse(matterId, previous, value) {
    const {data,error} = await supabase.from('matter_milestones')
      .update({discovery_responses_due_at:value})
      .eq('matter_id',matterId).eq('discovery_responses_due_at',previous)
      .select('matter_id,discovery_responses_due_at');
    if (error) throw error;
    return data?.length===1 && data[0]?.matter_id===matterId && sameResponse(data[0]?.discovery_responses_due_at,value);
  },
  async changeTask(previous, after) {
    const {error} = await supabase.from('tasks').update({due_at:after.due})
      .eq('id',previous.id).eq('matter_id',previous.matterId).eq('due_at',previous.due)
      .eq('owner',previous.owner).eq('priority',previous.priority)
      .eq('status',previous.status).select('id');
    if (error) throw error;
  },
};
