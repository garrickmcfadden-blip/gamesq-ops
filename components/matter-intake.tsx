'use client';

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { localDay } from '@/lib/calendar-day';
import { intakeMatches } from '@/lib/intake-matches';
import type { MatterIntake as IntakeInput } from '@/lib/intake-receipt';
import type { Matter } from '@/lib/types';

export type IntakeFields = Required<Omit<IntakeInput, 'id'>> & {
  clientPhone: string;
  clientEmail: string;
};

export function blankIntake(): IntakeFields {
  return {
    client: '', title: '', clientPhone: '', clientEmail: '', nextAction: '', owner: 'Garrick',
    incidentDate: '', claimNumber: '',
    stage: 'Intake', priority: 'medium', status: '', blocker: '', adjusterName: '',
    adjusterPhone: '', statute: '', projectedValue: '',
  };
}

export function hasIntakeChanges(value: IntakeFields) {
  const empty = blankIntake();
  return (Object.keys(empty) as (keyof IntakeFields)[]).some(key => empty[key] !== value[key]);
}

type IntakeProps = {
  value: IntakeFields;
  change: (fields: IntakeFields) => void;
  matters: readonly Matter[];
  open: (id: string) => void;
  submit: () => void;
  saving: boolean;
  invalid: boolean;
  unconfirmed: boolean;
  contactPending: boolean;
  retry: () => void;
  discard: () => void;
};

const stages: Matter['stage'][] = ['Intake', 'Treatment', 'Demand', 'Litigation', 'Resolution'];
const priorities: Matter['priority'][] = ['critical', 'high', 'medium', 'low'];
const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

function MatchRow({ match, open, draftDate, enterDate }: {
  draftDate: string;
  enterDate: () => void;
  match: ReturnType<typeof intakeMatches>[number];
  open: IntakeProps['open'];
}) {
  const { matter, byClaim, byName } = match;
  const reason = byClaim && byName ? 'Same name and claim' : byClaim ? 'Same claim number' : 'Same client name';
  const status = matter.status?.trim();
  const archived = matter.archived || status?.toLowerCase() === 'archived';
  const day = matter.incidentDate?.slice(0, 10);
  const dated = !!localDay(day);
  const entered = !!localDay(draftDate);
  const differ = entered && dated && draftDate !== day;
  return <li>
    <div className="intake-match-person">
      <span>{reason}</span>
      <strong><bdi>{matter.client || 'Name missing'}</bdi></strong>
      {matter.title && matter.title !== matter.client && <bdi>{matter.title}</bdi>}
    </div>
    <dl>
      <div><dt>Claim number</dt><dd><bdi>{matter.claimNumber?.trim() || 'Not recorded'}</bdi></dd></div>
      <div><dt>File status</dt><dd>{archived ? 'Archived' : status || 'Not recorded'}</dd></div>
      <div>
        <dt>Crash on file</dt>
        <dd>{dated ? <time dateTime={day}>{dateFormat.format(new Date(day + 'T00:00:00Z'))}</time>
          : matter.incidentDate || 'Not recorded'}</dd>
      </div>
      <div className="intake-date-pair" data-different={differ}>
        <dt>Draft crash date</dt>
        <dd>{entered ? <time dateTime={draftDate}>{dateFormat.format(new Date(draftDate + 'T00:00:00Z'))}</time>
          : <button type="button" className="intake-date-link" onClick={enterDate}
            aria-label="Enter date for the draft incident">Enter date <span aria-hidden="true">↓</span></button>}</dd>
        {differ && <dd>Dates differ</dd>}
      </div>
    </dl>
    <button type="button" onClick={() => open(matter.id)}
      aria-label={`Open ${matter.client} · ${matter.title}`}>Open</button>
  </li>;
}

// Keep keyboard and reading order identical to the visible layout. In a
// phone call, put the assignee in the first screen even with a short viewport.
const phoneMedia = '(max-width: 660px)';
const isPhone = () => window.matchMedia(phoneMedia).matches;
function watchWidth(changed: () => void) {
  const media = window.matchMedia(phoneMedia);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
}

export function MatterIntake({ value, change, matters, open, submit, saving, invalid, unconfirmed, contactPending, retry, discard }: IntakeProps) {
  const id = useId();
  const phoneLayout = useSyncExternalStore(watchWidth, isPhone, () => false);
  const [attempted, setAttempted] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [emailInvalid, setEmailInvalid] = useState(false);
  const [approved, setApproved] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(Boolean(value.status || value.blocker || value.adjusterName ||
    value.adjusterPhone || value.statute || value.projectedValue));
  const recovery = useRef<HTMLHeadingElement>(null);
  const retryContact = useRef<HTMLButtonElement>(null);
  const comparison = useRef<HTMLHeadingElement>(null);
  // The saved matter itself would match its own draft during the contact save.
  const matches = useMemo(() => contactPending ? [] : intakeMatches(matters, value.client, value.claimNumber),
    [contactPending, matters, value.client, value.claimNumber]);

  // Acknowledgment belongs to this proposed file and the exact records reviewed.
  const reviewKey = JSON.stringify([value.client, value.title, value.incidentDate, value.claimNumber,
    matches.map(({ matter: m }) => [m.id, m.client, m.title, m.incidentDate, m.claimNumber, m.status, m.archived])]);
  const reviewPending = matches.length > 0 && approved !== reviewKey;
  const locked = saving || unconfirmed || contactPending;
  const clientMissing = !value.client.trim();
  const titleMissing = !value.title.trim();
  const phoneInvalid = !!value.clientPhone.trim() && !/\p{Nd}/u.test(value.clientPhone);

  useEffect(() => {
    if (!unconfirmed || saving) return;
    if (contactPending) retryContact.current?.focus();
    else recovery.current?.focus();
  }, [contactPending, unconfirmed, saving]);

  function compare() {
    comparison.current?.focus({ preventScroll: true });
    comparison.current?.scrollIntoView({ block: 'start' });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || reviewPending || invalid) return;
    setAttempted(true);
    if (clientMissing || titleMissing || phoneInvalid) {
      document.getElementById(id + (clientMissing ? '-client' : titleMissing ? '-title' : '-clientPhone'))?.focus();
      return;
    }
    if (event.currentTarget.reportValidity()) submit();
  }

  function field(key: Exclude<keyof IntakeFields, 'stage' | 'priority'>, label: string, hint?: string) {
    const control = id + '-' + key;
    const date = key === 'incidentDate' || key === 'statute';
    const phone = key === 'clientPhone' || key === 'adjusterPhone';
    const email = key === 'clientEmail';
    const error = key === 'client' && attempted && clientMissing ? 'Enter the client’s name.'
      : key === 'title' && attempted && titleMissing ? 'Enter a matter title.'
      : key === 'clientPhone' && (attempted || phoneTouched) && phoneInvalid ? 'Enter a phone number with digits or leave this blank.'
      : email && emailInvalid ? 'Enter an email address like name@example.com or leave this blank.'
      : key === 'projectedValue' && invalid ? 'Enter a dollar amount like 1,250.50 or leave this blank.'
      : '';
    const required = key === 'client' || key === 'title';
    const showMatches = !unconfirmed && matches.length > 0 &&
      (key === 'client' || (key === 'claimNumber' && matches.some(m => m.byClaim)));
    return <div className={'intake-field intake-' + key}>
      <div>
        <label htmlFor={control}>{label}</label>
        {required && <small aria-hidden="true">Required</small>}
      </div>
      <input id={control} type={date ? 'date' : phone ? 'tel' : email ? 'email' : 'text'}
        required={required} value={value[key]} max={date ? '9999-12-31' : undefined}
        inputMode={key === 'projectedValue' ? 'decimal' : undefined}
        spellCheck={email || key === 'claimNumber' ? false : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint || key === 'nextAction' ? control + '-hint' : undefined}
        onBlur={event => {
          if (key === 'clientPhone') setPhoneTouched(true);
          if (email) setEmailInvalid(event.currentTarget.validity.typeMismatch);
        }}
        onInvalid={email ? () => setEmailInvalid(true) : undefined}
        onChange={event => {
          if (email && emailInvalid) setEmailInvalid(event.currentTarget.validity.typeMismatch);
          if (required || key === 'incidentDate' || key === 'claimNumber') setApproved(null);
          change({ ...value, [key]: event.target.value });
        }}/>
      {showMatches && <button className="intake-review-jump" type="button" aria-controls={id + '-matches'} onClick={compare}>
        <span>{key === 'claimNumber' ? 'Claim on file' : matches.length + (matches.length === 1 ? ' possible match' : ' possible matches')}</span>
        <span>Compare <span aria-hidden="true">{key === 'claimNumber' ? '↑' : '↓'}</span></span>
      </button>}
      {(error || hint) && <p id={control + '-hint'} role={error ? 'alert' : undefined}>{error || hint}</p>}
    </div>;
  }

  const contact = <div key="contact" className="intake-contact" role="group" aria-label="Optional client contact" aria-describedby={id + '-contact-help'}>
    {field('clientPhone', 'Client phone')}
    {field('clientEmail', 'Client email')}
    <p id={id + '-contact-help'}>Optional. Saves a shared contact. No message is sent.</p>
  </div>;
  const assignment = <div key="assignment" className="intake-step">
    {field('nextAction', 'Next action')}
    {field('owner', 'Owner')}
    <p id={id + '-nextAction-hint'}>Note only. Choose Set follow-up after saving.</p>
  </div>;

  return <form className="matter-intake" aria-labelledby={id + '-heading'} noValidate autoComplete="off" onSubmit={onSubmit}>
    <header>
      <h2 id={id + '-heading'}>New matter intake</h2>
      <p>Name and title are enough to start.</p>
    </header>

    {contactPending && (saving || !unconfirmed) ? <p className="intake-contact-saving" role="status">
      <strong>Matter saved</strong> <span>Saving client contact…</span>
    </p> : unconfirmed && <section className="intake-recovery">
      <div role="alert" aria-labelledby={id + '-recovery'}>
        <h3 id={id + '-recovery'} ref={recovery} tabIndex={-1}>
          {contactPending ? 'Matter saved · Contact unconfirmed' : 'Creation unconfirmed'}
        </h3>
        <p id={id + '-recovery-help'}>{contactPending
          ? 'Retry only the client contact. Clearing the contact draft leaves the saved matter unchanged.'
          : 'The matter may already exist. Retry the original save to check it. Your entries stay locked until you confirm the save or discard the draft.'}</p>
      </div>
      <button type="button" disabled={saving} onClick={retry} ref={retryContact} aria-describedby={id + '-recovery-help'}>
        {contactPending ? 'Retry client contact' : saving ? 'Checking…' : 'Retry original save'}
      </button>
      <button type="button" disabled={saving} onClick={discard}>{contactPending ? 'Clear contact draft' : 'Discard draft'}</button>
    </section>}

    <fieldset disabled={locked}>
      <legend className="sr-only">Client and next step</legend>
      <div className="intake-start">
        {field('client', 'Client name')}
        {field('title', 'Matter title')}
        {!unconfirmed && matches.length > 0 && <fieldset id={id + '-matches'} className="intake-matches" disabled={saving}>
          <legend className="sr-only">Review possible matches</legend>
          <h3 ref={comparison} tabIndex={-1}>{matches.length === 1 ? 'Compare the existing file' : 'Compare the existing files'}</h3>
          <p>Opening keeps your draft. Return via Matters → Resume intake.</p>
          <ul>{matches.map(match => <MatchRow key={match.matter.id} match={match} open={open} draftDate={value.incidentDate}
            enterDate={() => document.getElementById(id + '-incidentDate')?.focus()}/>)}</ul>
          <label>
            <input type="checkbox" checked={!reviewPending}
              onChange={event => setApproved(event.target.checked ? reviewKey : null)}/>
            I checked the matches and this is a separate matter.
          </label>
        </fieldset>}
        {phoneLayout ? [assignment, contact] : [contact, assignment]}
      </div>
    </fieldset>

    <div className="intake-setup">
      <fieldset disabled={locked}>
        <legend>Crash &amp; claim</legend>
        <div className="intake-pair">
          {field('incidentDate', 'Incident date')}
          {field('claimNumber', 'Claim number')}
        </div>
      </fieldset>
      <fieldset disabled={locked}>
        <legend>Case progress</legend>
        <div className="intake-pair">
          <div className="intake-field">
            <label htmlFor={id + '-stage'}>Matter stage</label>
            <select id={id + '-stage'} value={value.stage}
              onChange={event => change({ ...value, stage: event.target.value as Matter['stage'] })}>
              {stages.map(stage => <option key={stage}>{stage}</option>)}
            </select>
          </div>
          <div className="intake-field">
            <label htmlFor={id + '-priority'}>Matter priority</label>
            <select id={id + '-priority'} value={value.priority}
              onChange={event => change({ ...value, priority: event.target.value as Matter['priority'] })}>
              {priorities.map(priority => <option key={priority} value={priority}>
                {priority[0].toUpperCase() + priority.slice(1)}
              </option>)}
            </select>
          </div>
        </div>
      </fieldset>
    </div>

    <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>
        More details
        <span>{invalid && !expanded ? 'Check the projected value.' : 'Status, blocker, adjuster, statute date and projected value'}</span>
      </summary>
      <fieldset disabled={locked}>
        <legend className="sr-only">Optional matter details</legend>
        <div className="intake-extra">
          {field('status', 'Status')}
          {field('blocker', 'Blocker')}
          {field('adjusterName', 'Adjuster name')}
          {field('adjusterPhone', 'Adjuster phone')}
          {field('statute', 'Statute date', 'Enter the recorded date. No date is calculated.')}
          {field('projectedValue', 'Projected value', 'Leave blank if unknown. Use 0 for a confirmed zero.')}
        </div>
      </fieldset>
    </details>

    {!unconfirmed && !contactPending && <footer>
      <p role="status">{saving ? 'Saving matter…' : invalid ? 'Check the projected value in More details.'
        : reviewPending ? <button type="button" className="intake-review-return" aria-controls={id + '-matches'} onClick={compare}>
          Review matches to continue <span aria-hidden="true">↑</span>
        </button> : ''}</p>
      <div>
        {hasIntakeChanges(value) && <button type="button" disabled={saving} onClick={discard}>Discard draft</button>}
        <button type="submit" disabled={saving || invalid || reviewPending}>Create Matter</button>
      </div>
    </footer>}
  </form>;
}
