'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAttorneyView } from './auth-gate';
import { isOpenMatter } from '@/lib/open-matter';
import { useMissionControl } from '@/lib/store';
import { previewTaskPlan, taskKey, taskPlanNeeds } from '@/lib/task-saves';
import type { Task } from '@/lib/types';

function when(due: string) {
  const instant = new Date(due.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
  return instant.toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });
}

function PlanDialog({ before, file, blocked, close }: {
  before: Task; file: string; blocked: boolean; close: () => void;
}) {
  const { saveTaskPlan, taskSaves, recoverTaskSave } = useMissionControl();
  const needs = taskPlanNeeds(before);
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [owner, setOwner] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('09:00');
  const [review, setReview] = useState<Task>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = useId();
  const pending = taskSaves.recovery.some(row => row.id === before.id && row.kind === 'plan');

  useEffect(() => {
    const modal = dialog.current!;
    const trigger = document.activeElement as HTMLElement | null;
    modal.showModal();
    return () => {
      modal.close();
      const fallback = document.getElementById('workspace-task-' + before.id) || document.getElementById('workspace-content');
      (trigger?.isConnected && !trigger.matches(':disabled') ? trigger : fallback)?.focus();
    };
  }, [before.id]);
  useEffect(() => { if (review) back.current?.focus(); }, [review]);

  function preview() {
    if (blocked || saving) return;
    try {
      setReview(previewTaskPlan(before, owner, day, time));
      setError('');
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Check your entries.');
    }
  }

  async function confirm() {
    if (!review || saving || (blocked && !pending)) return;
    setSaving(true);
    const ok = pending ? await recoverTaskSave(before.id) : await saveTaskPlan(before, review);
    if (ok) close();
    else { setSaving(false); setFailed(true); }
  }

  return createPortal(
    <dialog className="task-plan-dialog" aria-labelledby={title} ref={dialog}
      onCancel={event => { event.preventDefault(); if (!saving) close(); }}
      onClick={event => event.stopPropagation()}>
      <h2 id={title}>{review ? 'Review task changes' : 'Fill in task details'}</h2>
      <p>{file}</p>
      <strong>{before.title}</strong>
      {review ? <>
        <dl>
          <dt>Owner{!needs.owner && ' · unchanged'}</dt>
          <dd>{needs.owner && <span>{before.owner.trim() || 'Unassigned'} → </span>}{review.owner}</dd>
          <dt>Due{!needs.due && ' · unchanged'}</dt>
          <dd>{needs.due && <span>No due date → </span>}<time dateTime={review.due}>{when(review.due)}</time></dd>
        </dl>
        {needs.due && Date.parse(review.due) < Date.now() && <p role="alert">This time is already past.</p>}
        <p>Task status stays {before.status.replace('_', ' ')}. Calendar events and case dates stay unchanged.</p>
        {failed && <p role="alert">{taskSaves.error || 'The task could not be verified. Close and check the latest task.'}</p>}
        <footer>
          <button type="button" disabled={saving} onClick={close}>{failed ? 'Close' : 'Cancel'}</button>
          {!failed && <button type="button" ref={back} disabled={saving} onClick={() => setReview(undefined)}>Back</button>}
          {(!failed || pending) && <button type="button" className="task-plan-primary"
            disabled={saving || (pending ? !taskSaves.ready || taskSaves.busy : blocked)}
            onClick={() => void confirm()}>{saving ? 'Checking…' : pending ? 'Read task again' : 'Save changes'}</button>}
        </footer>
      </> : <form onSubmit={event => { event.preventDefault(); event.stopPropagation(); preview(); }} onChange={() => setError('')}>
        {needs.owner ? <>
          <p>Current owner · {before.owner.trim() || 'Unassigned'}</p>
          <label>New owner<select required value={owner} onChange={event => setOwner(event.target.value)}>
            <option value="">Choose an owner</option><option>Garrick</option><option>Doug</option>
          </select></label>
        </> : <p>Owner · {before.owner}</p>}
        {needs.due ? <>
          <div className="task-plan-clock">
            <label>Due date<input type="date" required value={day} onChange={event => setDay(event.target.value)}/></label>
            <label>Due time<input type="time" required value={time} onChange={event => setTime(event.target.value)}/></label>
          </div>
          <p>Defaults to 9 AM local time · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
        </> : <p>Due · {when(before.due)} · unchanged</p>}
        {error && <p role="alert">{error}</p>}
        {blocked && <p role="alert">Check the current task and pending changes before saving.</p>}
        <footer>
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="task-plan-primary" disabled={blocked ||
            (needs.owner && !owner) || (needs.due && (!day || !time))}>Review changes</button>
        </footer>
      </form>}
    </dialog>, document.body,
  );
}

export function TaskPlanAction({ task }: { task: Task }) {
  const attorney = useAttorneyView();
  const { matters, taskSaves, reviewMoves, pendingWrites, refreshIssue } = useMissionControl();
  const [before, setBefore] = useState<Task>();
  const needs = taskPlanNeeds(task);
  if (!attorney || task.status === 'done' || (!needs.owner && !needs.due && !before)) return null;
  const matter = matters.find(row => row.id === task.matterId);
  if (!matter || !isOpenMatter(matter)) return null;
  if (!matter.status?.trim()) return <p className="task-plan-status">Check the file status in Details before assigning work.</p>;
  let stale = false;
  try {
    const current = taskKey(task);
    if (!needs.due && !/(?:Z|[+-]\d\d(?::?\d\d)?)$/.test(task.due)) return null;
    stale = !!before && taskKey(before) !== current;
  }
  catch { return null; }
  const blocked = stale || pendingWrites || refreshIssue || !reviewMoves.available || reviewMoves.blocked(task.id) ||
    !taskSaves.ready || taskSaves.busy || taskSaves.recovery.length >= 32 || !!taskSaves.updates[task.id];
  const label = needs.owner ? (needs.due ? 'Set owner & due date' : 'Assign owner') : 'Set due date';
  return <>
    <button className="task-plan-open" type="button" aria-haspopup="dialog" aria-label={label + ' · ' + task.title}
      disabled={blocked} onClick={event => { event.stopPropagation(); setBefore({ ...task }); }}>{label}</button>
    {before && <PlanDialog before={before} file={matter.client + ' · ' + matter.title}
      blocked={blocked} close={() => setBefore(undefined)}/>}
  </>;
}
