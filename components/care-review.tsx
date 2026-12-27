'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAttorneyView } from '@/components/auth-gate';
import { dayGap, localDay } from '@/lib/calendar-day';
import { careDraft, careLabels, careReviews, careStart, type CareKind, type CareStatus } from '@/lib/care-review';
import { historyDate } from '@/lib/matter-history';
import { useMissionControl } from '@/lib/store';
import type { Matter } from '@/lib/types';

type Props = { matter: Matter; today: string };

export function CareReview({ matter, today }: Props) {
  const attorney = useAttorneyView();
  const { selectedMatterId, activity, milestones } = useMissionControl();
  const current = useMemo(() => {
    if (attorney && selectedMatterId === matter.id) return careReviews([matter], milestones, activity, today).get(matter.id);
  }, [attorney, selectedMatterId, matter, milestones, activity, today]);
  if (!current) return null;
  return <CareEditor key={JSON.stringify([matter.id, matter.client, matter.title])}
    matter={matter} current={current} today={today}/>;
}

function CareEditor({ matter, current, today }: Props & { current: CareStatus }) {
  const { touchState, createActivity } = useMissionControl();
  const lock = useRef(false);
  const panel = useRef<HTMLElement>(null);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const [draft, setDraft] = useState<{ kind: CareKind; day: string; opened: string }>();
  const [result, setResult] = useState<'idle' | 'saving' | 'saved' | 'unconfirmed' | 'day-changed'>('idle');
  const { alert, label, day, detail, scheduled, completed, noVisit, barrier } = current;
  const actions: CareKind[] = ['scheduled', 'completed', 'none', barrier ? 'resolved' : 'barrier'];
  const kind = draft?.kind;
  const changed = result === 'day-changed' || (draft && draft.opened !== today);
  const failed = result === 'unconfirmed' || touchState === 'unconfirmed';
  const blocked = failed || result === 'saving' || touchState === 'saving';
  const { entry, error } = draft ? careDraft(matter, current, draft.kind, draft.day, today) : {};
  const replacing = scheduled && ((kind === 'scheduled' && draft?.day !== scheduled) || kind === 'none');
  const title = !matter.title || matter.title === matter.client ? matter.client
    : matter.title.startsWith(matter.client + ' · ') ? matter.title : matter.client + ' · ' + matter.title;
  const canReuseDate = scheduled && draft?.day !== scheduled &&
    ((kind === 'completed' && scheduled <= today) ||
      (kind === 'scheduled' && scheduled >= today && current.planUpdated !== today));

  useEffect(() => {
    if (result !== 'saved') return;
    lock.current = false;
    if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
  }, [result]);

  function close() {
    setDraft(undefined);
    setResult('idle');
    anchor.current?.focus();
  }

  async function save() {
    if (!entry || !draft || blocked || lock.current || changed) return;
    if (localDay(new Date()) !== today) { setResult('day-changed'); return; }
    lock.current = true;
    setResult('saving');
    // Never retry an ambiguous write. The store needs a fresh read before another activity save.
    try {
      if (await createActivity(entry)) {
        setResult('saved');
        setDraft(undefined);
        return;
      }
    } catch { /* Same recovery as a missing save confirmation. */ }
    setResult('unconfirmed');
  }

  return <section ref={panel} id="care-review" tabIndex={-1} aria-labelledby="care-title" className="care-review">
    <div className="care-heading">
      <h4 id="care-title">Treatment follow-up</h4>
      <p data-alert={alert}><strong>{label}</strong>
        {day && <> · {alert === 'stale' && (day === completed ? 'Last visit ' : 'Last plan update ')}<time dateTime={day}>{historyDate(day)}</time></>}
      </p>
    </div>
    <p>{detail}</p>
    <div className="care-facts">
      {completed && (alert || scheduled || noVisit) && !(alert === 'stale' && completed === day) &&
        <span>Last completed <time dateTime={completed}>{historyDate(completed)}</time></span>}
      {scheduled && (alert === 'barrier' || alert === 'stale') && <span>
        {scheduled < today ? 'Outcome unconfirmed' : 'Scheduled'} <time dateTime={scheduled}>{historyDate(scheduled)}</time>
      </span>}
      {noVisit && alert && <span>No visit planned as of <time dateTime={noVisit}>{historyDate(noVisit)}</time></span>}
    </div>
    <div className="care-actions" role="group" aria-label="Choose a visit or barrier update">
      {actions.map(action => <button type="button" disabled={blocked} key={action} aria-pressed={action === kind}
        onClick={event => {
          if (lock.current) return;
          anchor.current = event.currentTarget;
          setResult('idle');
          setDraft(action === kind ? undefined : { kind: action, day: action === 'scheduled' ? '' : today, opened: today });
        }}>{careLabels[action]}</button>)}
    </div>
    {draft && <div className="care-editor">
      <div className="care-date">
        <label>{kind === 'scheduled' || kind === 'completed' ? 'Visit date' : 'Update date'}
          <input type="date" value={draft.day} disabled={blocked || !!changed}
            min={kind === 'scheduled' ? today : careStart(matter)} max={kind === 'scheduled' ? undefined : today}
            aria-invalid={!!draft.day && !!error} aria-describedby="care-preview"
            onChange={event => setDraft({ ...draft, day: event.target.value })}/>
        </label>
        {canReuseDate && scheduled &&
          <button type="button" disabled={blocked || !!changed} onClick={() => setDraft({ ...draft, day: scheduled })}>
            Use planned date {historyDate(scheduled)}
          </button>}
      </div>
      <div id="care-preview" aria-live="polite">
        <strong>Shared history for {title}</strong>
        {changed ? <p role="alert">The day changed. Cancel and check the date again.</p>
          : error ? <p className={draft.day ? 'care-error' : ''}>{error}</p>
          : <>
            <p>{entry?.summary}</p>
            {kind === 'scheduled' && dayGap(today, draft.day) > 366 && <p className="care-error">More than a year away. Check the year before saving.</p>}
            {replacing && <p>Replaces the {historyDate(scheduled)} plan. The prior visit stays in history.</p>}
            {scheduled && scheduled < today && kind === 'completed' && draft.day !== scheduled &&
              <p>The {historyDate(scheduled)} visit will still need confirmation.</p>}
            <p>This leaves the client check-in date unchanged.</p>
          </>}
      </div>
      <div className="care-buttons">
        <button type="button" disabled={blocked} onClick={close}>Cancel</button>
        <button type="button" className="care-save" disabled={blocked || !entry || !!changed} onClick={save}>
          {result === 'saving' ? 'Saving…' : 'Save update'}
        </button>
      </div>
    </div>}
    <div role="status">{result === 'saved' && 'Saved to shared history. Check-in date unchanged.'}</div>
    {failed && <div className="care-recovery" role="alert">
      <p>Activity save unconfirmed. Reload and check {result === 'unconfirmed' ? title + ' in History' : 'the original matter’s history'} before trying again.</p>
      <button type="button" onClick={() => window.location.reload()}>Reload to verify</button>
    </div>}
  </section>;
}
