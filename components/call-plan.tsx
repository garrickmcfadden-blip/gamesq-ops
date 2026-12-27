'use client';

import { useMemo, useRef, useState } from 'react';
import { useAttorneyView } from '@/components/auth-gate';
import { localDay } from '@/lib/calendar-day';
import { buildCallPlan, callNoteSections, preferenceEntry, preferenceLabels, type Preference } from '@/lib/call-plan';
import type { BriefRow } from '@/lib/daily-brief';
import { historyDate } from '@/lib/matter-history';
import { isOpenMatter } from '@/lib/open-matter';
import { useMissionControl } from '@/lib/store';

type Props = {
  row: BriefRow;
  today: string;
  onHistory: () => void;
  onTask: (id: string) => void;
};

function displayTime(time: string) {
  const hour = Number(time.slice(0, 2));
  return (hour % 12 || 12) + time.slice(2) + (hour < 12 ? ' AM' : ' PM');
}

export function CallPlan(props: Props) {
  const attorney = useAttorneyView();
  const { matter } = props.row;
  if (!attorney || !matter.id || !isOpenMatter(matter)) return null;
  return <Plan key={matter.id} {...props}/>;
}

function Plan({ row, today, onHistory, onTask }: Props) {
  const { matter } = row;
  const { activity, tasks, waitingOn, createActivity, touchState } = useMissionControl();
  const plan = useMemo(() => buildCallPlan(matter, { activity, tasks, waitingOn }, today),
    [matter, activity, tasks, waitingOn, today]);
  const { preference, notes, review, requests, delegated } = plan;
  const opener = useRef<HTMLButtonElement>(null);
  const lock = useRef(false);
  const [draft, setDraft] = useState<{ kind: Preference | ''; after: string; day: string; prior?: string; checked: boolean }>();
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'unconfirmed' | 'changed'>('idle');
  const entry = draft && preferenceEntry(matter, draft.kind, draft.after, draft.day);
  const duplicate = !!draft && preference?.day === today && preference.kind === draft.kind && preference.after === draft.after;
  const changed = state === 'changed' || !!draft && (draft.day !== today || draft.prior !== preference?.id);
  const busy = state === 'saving' || state === 'unconfirmed' || touchState !== 'idle';
  const hasContent = review || notes.length || requests.length || delegated.length;

  async function save() {
    if (!draft?.checked || !entry || busy || changed || duplicate || lock.current) return;
    if (localDay(new Date()) !== today) { setState('changed'); return; }
    lock.current = true;
    setState('saving');
    try {
      if (await createActivity(entry)) {
        setDraft(undefined);
        setState('saved');
        lock.current = false;
        return;
      }
    } catch { /* An unconfirmed write requires verification before a retry. */ }
    setState('unconfirmed');
  }

  return <section className="call-plan" aria-label="Before the call">
    <div className="call-plan-head">
      <h4>Before the call</h4>
      <button type="button" aria-expanded={!!draft} disabled={busy} ref={opener}
        onClick={() => {
          setState('idle');
          setDraft(draft ? undefined : { kind: '', after: '', day: today, prior: preference?.id, checked: false });
        }}>{draft ? 'Cancel' : preference ? 'Update preference' : 'Record preference'}</button>
    </div>
    {preference && <div className="call-preference">
      <strong>{preferenceLabels[preference.kind]}{preference.after && ' · After ' + displayTime(preference.after)}</strong>
      <small>Saved {historyDate(preference.day)}{preference.after && ' · Verify the client’s time zone'}</small>
    </div>}
    {plan.unclear ? <div className="call-caution">Contact instructions need review. Check history before reaching out.</div>
      : review && !notes.some(n=>n.contact) && !preference && <div className="call-caution">Check the client’s timing and channel instructions before reaching out.</div>}
    {draft && <div className="call-editor">
      <strong>{matter.client} · {matter.claimNumber || matter.title}</strong>
      <label>Contact instructions
        <select disabled={busy} value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as Preference | '', after: '', checked: false })}>
          <option value="">Choose after checking</option>
          {Object.entries(preferenceLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
        </select>
      </label>
      {draft.kind === 'phone' && <label>Call after (optional)
        <input type="time" value={draft.after} disabled={busy}
          onChange={e => setDraft({ ...draft, after: e.target.value, checked: false })}/>
      </label>}
      {changed && <span role="alert">The day or preference changed. Cancel and review again.</span>}
      {duplicate && <span role="status">Already saved today.</span>}
      {entry && !changed && !duplicate && <>
        <div>Shared history · {entry.summary}</div>
        <label className="call-verify">
          <input type="checkbox" disabled={busy} checked={draft.checked}
            onChange={e => setDraft({ ...draft, checked: e.target.checked })}/>
          I checked this client’s instructions.
        </label>
      </>}
      <button type="button" disabled={!draft.checked || !entry || busy || changed || duplicate} onClick={save}>
        {state === 'saving' ? 'Saving…' : 'Save preference'}
      </button>
    </div>}
    {state === 'unconfirmed' && <div role="alert">Save unconfirmed. Reload and check this matter’s history before trying again.</div>}
    <div role="status">{state === 'saved' && 'Preference saved. No contact logged.'}</div>
    {notes.map(note => <div className="call-source" data-contact={note.contact} key={note.id}>
      <small>
        {note.contact && <span className="sr-only">Check contact wording. </span>}
        {note.day ? <>Note recorded <time dateTime={note.day}>{historyDate(note.day)}</time></> : 'Check note date'}
      </small>
      <blockquote tabIndex={note.body.length > 180 || note.body.split('\n', 7).length > 6 ? 0 : undefined}>{callNoteSections(note.body).map((section, i) =>
        <span className="call-passage" key={i} data-promise={section.promise}>
          {section.lines.map(({ text, contact }, j) => contact ? <mark key={j}>{text}</mark>
            : section.promise ? <span key={j}>{text}</span> : text)}
        </span>)}</blockquote>
    </div>)}
    {requests.map(request => <div className="call-wait" key={request.id}>
      <small>Open request · {request.waitingOn || 'Party unspecified'}</small>
      <strong>{request.subject}</strong>
    </div>)}
    {delegated.map(task => <div className="call-work" key={task.id}>
      <small>Doug · <time dateTime={task.day}>{historyDate(task.day)}</time></small>
      <strong>{task.title}</strong>
    </div>)}
    {hasContent ? <div className="call-plan-links">
      <button type="button" onClick={onHistory}>{plan.otherNotes ? 'All notes and history' : 'Check history'}</button>
      <button type="button" onClick={() => onTask(matter.id)}>Add team follow-up</button>
    </div> : <div>Check the client’s preferred timing and channel.</div>}
  </section>;
}
