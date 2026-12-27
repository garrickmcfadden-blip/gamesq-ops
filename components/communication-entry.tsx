'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { Matter } from '@/lib/types';
import {
  communicationEntry, compareMailDates, readMailDate, reviewMailDates,
  type Communication, type Channel, type Direction, type MailDateReview, type RecordedEmailDates,
} from '@/lib/communication-entry';

type Props = {
  matter: Matter;
  today: string;
  onSave: (entry: Communication) => Promise<boolean>;
  emailDates?: RecordedEmailDates;
};

function matterCaption({ client, title }: Pick<Matter, 'client' | 'title'>) {
  const name = client.trim();
  const text = title?.trim();
  if (!text || text === name) return name;
  const suffix = text.slice(name.length);
  return text.startsWith(name) && /^\s*[·|:–—-]/.test(suffix) ? text : name + ' · ' + text;
}

function EmailDateReview({ matter, today, emailDates, choose }: {
  matter: Matter; today: string; emailDates: RecordedEmailDates; choose: (day: string) => void;
}) {
  const panel = useId();
  const picker = useRef<HTMLInputElement>(null);
  const job = useRef<AbortController>();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [review, setReview] = useState<MailDateReview>();
  const comparison = review && compareMailDates(review, emailDates);
  useEffect(() => () => job.current?.abort(), []);

  function close() {
    job.current?.abort();
    setReview(undefined);
    setReading(false);
    setOpen(false);
  }

  async function scan(files: File[]) {
    if (!files.length) return;
    job.current?.abort();
    const controller = new AbortController();
    job.current = controller;
    setReview(undefined);
    setReading(true);
    const result = await reviewMailDates(files, today, controller.signal);
    if (controller.signal.aborted) return;
    setReview(result);
    setReading(false);
  }

  return <>
    <button type="button" aria-expanded={open} aria-controls={panel}
      onClick={() => open ? close() : setOpen(true)}>{open ? 'Clear and close review' : 'Review email dates'}</button>
    <section id={panel} hidden={!open} className="comm-review" aria-label="Local email date review"
      onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      {open && <>
        <strong>{matterCaption(matter)}</strong>
        <p>Verify each email belongs to this matter. Only the Date header is used on this device. No files are uploaded.</p>
        <p>Matches are by local date only, using inbound and outbound emails logged with an actual date. A match can refer to a different message.</p>
        <input type="file" hidden multiple accept=".eml" aria-label="Choose email files to compare" ref={picker}
          onChange={event => {
            const files = Array.from(event.target.files || []);
            event.target.value = '';
            void scan(files);
          }}/>
        <button type="button" disabled={reading} onClick={() => picker.current?.click()}>
          {reading ? 'Reading dates…' : 'Choose .eml files'}
        </button>
        <div role="status">
          {review && comparison && <>
            {review.dates.length
              ? <strong>{comparison.gaps.length} possible {comparison.gaps.length === 1 ? 'gap' : 'gaps'} · {comparison.matches.length} matching {comparison.matches.length === 1 ? 'date' : 'dates'}</strong>
              : <strong>No usable local dates.</strong>}
            {!!review.unreadable && <p>Skipped {review.unreadable} with an unreadable file or unclear date.</p>}
            {!!review.future && <p>Skipped {review.future} with a future local date.</p>}
          </>}
        </div>
        {comparison && !!comparison.gaps.length && <ul className="comm-days" aria-label="Possible gaps">
          {comparison.gaps.map(({ day, count }) => <li key={day}>
            <span><time dateTime={day}>{day}</time> · {count} {count === 1 ? 'file' : 'files'}</span>
            <button type="button" aria-label={'Review entry for ' + day} onClick={() => choose(day)}>Review entry</button>
          </li>)}
        </ul>}
        {comparison && !!comparison.matches.length && <details>
          <summary>Dates already in history ({comparison.matches.length})</summary>
          <ul className="comm-days">{comparison.matches.map(({ day, count }) => <li key={day}>
            <span><time dateTime={day}>{day}</time> · {count} {count === 1 ? 'file' : 'files'}</span>
          </li>)}</ul>
        </details>}
      </>}
    </section>
  </>;
}

export function CommunicationEntry({ matter, today, onSave, emailDates }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const [target, setTarget] = useState<Pick<Matter, 'id' | 'client' | 'title'>>();
  const [channel, setChannel] = useState<Channel>('email');
  const [direction, setDirection] = useState<Direction | ''>('');
  const [day, setDay] = useState(today);
  const [note, setNote] = useState('');
  const [party, setParty] = useState('');
  const prefix = party ? '['+party+'] ' : '';
  const [confirmed, setConfirmed] = useState(false);
  const [header, setHeader] = useState<Awaited<ReturnType<typeof readMailDate>>>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [pending, setPending] = useState<'reading' | 'saving' | ''>('');
  const [discard, setDiscard] = useState(false);
  const [reviewDay, setReviewDay] = useState('');
  const changed = target && (matter.id !== target.id || matter.client !== target.client || matter.title !== target.title);
  const reviewChanged = reviewDay && (emailDates?.matterId !== matter.id || emailDates.days.has(reviewDay));
  const entry = target && !changed && !reviewChanged && communicationEntry(target.id, channel, direction, day, prefix+note, today);
  const dirty = !!target && (!!direction || channel !== 'email' || day !== (reviewDay || today) || !!note || !!party || !!pending || !!header);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true; }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function startEntry(prefill = '') {
    if (locked.current || modal.current?.open || (prefill && (!emailDates || emailDates.days.has(prefill)))) return;
    setTarget({ id: matter.id, client: matter.client, title: matter.title });
    setDay(prefill || today);
    setReviewDay(prefill);
    setSaved('');
    modal.current?.showModal();
  }

  function clear() {
    setTarget(undefined);
    setChannel('email');
    setDirection('');
    setDay(today);
    setNote('');
    setParty('');
    setHeader(undefined);
    setConfirmed(false);
    setError('');
    setDiscard(false);
    setReviewDay('');
    modal.current?.close();
  }

  function cancel() {
    if (locked.current) return;
    if (dirty) setDiscard(true);
    else clear();
  }

  async function read(file?: File) {
    if (!file || locked.current) return;
    locked.current = true;
    setPending('reading');
    setConfirmed(false);
    setHeader(undefined);
    setError('');
    try {
      const date = await readMailDate(file);
      if (!date || date.local > today) setError('No usable email date. Verify the actual date and enter it manually.');
      else setHeader(date);
    } catch {
      setError('Could not read this file. Enter the date manually.');
    } finally {
      setPending('');
      locked.current = false;
    }
  }

  async function save() {
    if (!entry || !confirmed || !target || locked.current || header || discard) return;
    locked.current = true;
    setPending('saving');
    setError('');
    setConfirmed(false);
    const message = 'Save unconfirmed. Check shared history before retrying. Your draft is still here.';
    try {
      if (await onSave(entry)) {
        setSaved(target.id);
        clear();
      } else setError(message);
    } catch {
      setError(message);
    } finally {
      setPending('');
      locked.current = false;
    }
  }

  return <div className="comm-entry">
    <button type="button" className="comm-launch" aria-haspopup="dialog" onClick={() => startEntry()}>
      <span aria-hidden="true">+</span> Log communication
    </button>
    {emailDates?.matterId === matter.id && <EmailDateReview key={matter.id} matter={matter}
      today={today} emailDates={emailDates} choose={startEntry}/>}
    <span role="status">{saved === matter.id && 'Saved to shared history.'}</span>
    <dialog className="comm-dialog" ref={modal} aria-labelledby="communication-title"
      onCancel={event => { event.preventDefault(); cancel(); }}
      onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <h3 id="communication-title">Log communication</h3>
      <p className="comm-client">{target && matterCaption(target)}</p>
      {changed && <p role="alert">The selected matter changed. Copy your draft before closing and reopen the intended file.</p>}
      {reviewChanged && pending !== 'saving' && <p role="alert">History changed. Check this date in shared history before adding another entry.</p>}
      <fieldset disabled={!!pending || !!changed || discard}>
        <div className="comm-fields">
          <label>Channel<select value={channel} disabled={!!reviewDay} onChange={e => {
            setChannel(e.target.value as Channel); setConfirmed(false); setHeader(undefined); setError('');
          }}>
            <option value="email">Email</option><option value="call">Call</option><option value="text">Text</option>
          </select></label>
          <label>Direction<select value={direction} onChange={e => { setDirection(e.target.value as Direction | ''); setConfirmed(false); }}>
            <option value="">Choose</option><option>Inbound</option><option>Outbound</option>
          </select></label>
          <label>Party<select aria-label="Communication party" value={party} onChange={e=>{setParty(e.target.value);setConfirmed(false);}}>
            <option value="">Unspecified</option><option>Client</option><option>Carrier</option><option>Provider</option><option>Other</option>
          </select></label>
          <label>Actual date<input type="date" max={today} value={day} readOnly={!!reviewDay}
            onChange={e => { setDay(e.target.value); setConfirmed(false); setHeader(undefined); }}/></label>
        </div>
        {channel === 'email' && !reviewDay && <div className="comm-import">
          <input type="file" ref={picker} hidden accept=".eml" aria-label="Choose email file" onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ''; void read(file);
          }}/>
          <button type="button" onClick={() => picker.current?.click()}>Read date from .eml</button>
          <span>Only the Date header is used, on this device. No upload.</span>
          {header && <div className="comm-choice">
            <span>Header day {header.day} (UTC{header.zone})</span>
            <button type="button" onClick={() => { setDay(header.local); setConfirmed(false); setHeader(undefined); }}>Use local date {header.local}</button>
            <button type="button" onClick={() => setHeader(undefined)}>Keep manual date</button>
          </div>}
        </div>}
        <label>Brief summary (optional)
          <textarea autoComplete="off" rows={2} maxLength={280-prefix.length} value={note} placeholder={'Up to '+(280-prefix.length)+' characters'}
            onChange={e => { setNote(e.target.value); setConfirmed(false); }}/>
        </label>
        {prefix.length+note.length>280 && <p role="alert">Shorten the summary by {prefix.length+note.length-280} characters to include this party.</p>}
        <div className="comm-preview">
          <strong>Shared history preview</strong>
          <p>{entry ? entry.summary : !direction ? 'Choose a direction.' : 'Check the matter and enter a valid date through today.'}</p>
        </div>
        <p>This entry sends no message and leaves the client check-in date unchanged.</p>
        <label className="comm-confirm"><input type="checkbox" checked={confirmed} disabled={!entry || !!header}
          onChange={e => setConfirmed(e.target.checked)}/>{reviewDay
            ? 'I verified this email belongs to this matter and checked its date, direction and shared entry.'
            : 'I checked the matter, date and shared entry.'}</label>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <div className="comm-actions">
        {discard ? <>
          <strong>Discard this draft?</strong>
          <button type="button" onClick={() => setDiscard(false)}>Keep editing</button>
          <button type="button" onClick={clear}>Discard draft</button>
        </> : <>
          <button type="button" disabled={!!pending} onClick={cancel}>Cancel</button>
          <button type="button" className="comm-save" disabled={!entry || !confirmed || !!pending || !!header} onClick={save}>
            {pending === 'saving' ? 'Saving…' : pending === 'reading' ? 'Reading date…' : 'Save to history'}
          </button>
        </>}
      </div>
    </dialog>
  </div>;
}
