import { dayGap, localDay } from './calendar-day';
import { dueKey, taskCreationDue, taskKey } from './task-saves';
import type { Task } from './types';

export type ReviewPair = { response:string; task:Task };
export type ShiftPlan = { before:ReviewPair; after:ReviewPair; days:number };
export type ShiftReader = (matterId:string, taskId:string)=>Promise<ReviewPair>;
export type ShiftStore = {
  read:ShiftReader;
  changeResponse:(matterId:string, previous:string, value:string)=>Promise<boolean>;
  changeTask:(previous:Task, after:Task)=>Promise<void>;
};

// The response is a recorded date on the firm's calendar. No court rules or
// weekends are assumed. Keep the local clock time on the selected task.
export function reviewInterval(pair: ReviewPair):number|undefined {
  try {
    taskKey(pair.task);
    const date = localDay(pair.response.slice(0,10));
    const due = localDay(pair.task.due);
    if (!date || !due || pair.task.status==='done' ||
      !/(Z|[+-]\d\d(:?\d\d)?)$/.test(pair.task.due)) return;
    if (pair.response.length>10 && !localDay(pair.response)) return;
    const n = dayGap(due,date);
    if (n>0 && Number.isInteger(n)) return n;
  } catch { return; }
}

export function planReview(before: ReviewPair, newDay: string):ShiftPlan|undefined {
  const days = reviewInterval(before);
  if (!days || !newDay || localDay(newDay)!==newDay || newDay===before.response.slice(0,10)) return;
  const review = new Date(Date.parse(newDay+'T12:00:00Z') - days*86400000).toISOString().slice(0,10);
  if (!localDay(review)) return;
  const previous = new Date(before.task.due.replace(' ','T').replace(/([+-]\d\d)$/,'$1:00'));
  const part = (v:number)=>String(v).padStart(2,'0');
  const time = [previous.getHours(),previous.getMinutes(),previous.getSeconds()].map(part).join(':');
  const fraction = /\.\d{1,6}/.exec(before.task.due)?.[0] || '';
  const response = newDay + before.response.slice(10);
  try {
    const due = taskCreationDue(review+'T'+time+fraction);
    // Reject a repeated local hour as well as a skipped hour rather than
    // silently choosing which of two instants the attorney meant.
    const moved = new Date(due);
    const alternateOffset = new Date(moved.getTime()+86_400_000).getTimezoneOffset()-moved.getTimezoneOffset();
    if (alternateOffset > 0) {
      const later = new Date(moved.getTime()+alternateOffset*60_000);
      if (localDay(later)===review && later.getHours()===moved.getHours() && later.getMinutes()===moved.getMinutes()) return;
    }
    const after = { response, task:{ ...before.task, due } };
    if (reviewInterval(after)!==days) return;
    return {before,after,days};
  } catch { return; }
}

// A freshly edited calendar day may come back as UTC midnight. Accept
// equivalent serializations only when the recorded calendar day also agrees.
export function sameResponse(a:string,b:string) {
  if(!a || !b || a.slice(0,10)!==b.slice(0,10) || !localDay(a) || !localDay(b))return false;
  const exact=(value:string)=>dueKey(value.length===10?value+'T00:00:00Z':value);
  try {return exact(a)===exact(b);} catch {return false;}
}

export function samePair(a: ReviewPair, b: ReviewPair) {
  try { return sameResponse(a.response,b.response) && taskKey(a.task) === taskKey(b.task); }
  catch { return false; }
}

export type ShiftResult = { state:'verified'|'stale'|'partial'|'unknown'|'unchanged'; actual?:ReviewPair };

// Two existing tables, no privileged endpoint. Read before any write, guard
// each update against concurrent edits, and verify both records after each
// step. Never reverse a factual change or replay an uncertain write.
export async function applyReviewChange(store:ShiftStore, plan:ShiftPlan):Promise<ShiftResult> {
  const {before,after,days} = plan;
  const check = planReview(before,after.response.slice(0,10));
  if (!check || check.days!==days || !samePair(check.after,after)) return {state:'stale'};
  const {id,matterId} = before.task;
  const read = async () => {
    try { return await store.read(matterId,id); } catch { return undefined; }
  };
  const original = await read();
  if (!original) return {state:'unknown'};
  if (!samePair(original,before)) return {state:'stale',actual:original};
  const interim = { response:after.response, task:before.task };
  let accepted = false;
  try { accepted = await store.changeResponse(matterId, original.response, after.response); } catch { /* never assume a write */ }
  const response = await read();
  if (!response) return {state:'unknown'};
  if (samePair(response,before)) return {state:'unchanged',actual:response};
  if (!samePair(response,interim)) return {state:'stale',actual:response};
  if (!accepted) return {state:'partial',actual:response};
  try { await store.changeTask(before.task,after.task); } catch { /* a receipt can be lost */ }
  const actual = await read();
  if (!actual) return {state:'unknown'};
  return {state:samePair(actual,after)?'verified':samePair(actual,interim)?'partial':'stale',actual};
}
