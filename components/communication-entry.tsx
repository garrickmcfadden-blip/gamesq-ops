'use client';

import { useEffect, useRef, useState } from 'react';
import type { Matter } from '@/lib/types';
import { communicationEntry, readMailDate, type Communication, type Channel, type Direction } from '@/lib/communication-entry';

type Props = { matter: Matter; today: string; onSave: (entry: Communication) => Promise<boolean> };

export function CommunicationEntry({ matter, today, onSave }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const [target, setTarget] = useState<Pick<Matter, 'id' | 'client' | 'title'>>();
  const [channel, setChannel] = useState<Channel>('email');
  const [direction, setDirection] = useState<Direction | ''>('');
  const [day, setDay] = useState(today);
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [header, setHeader] = useState<Awaited<ReturnType<typeof readMailDate>>>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [pending, setPending] = useState<'reading' | 'saving' | ''>('');
  const [discard, setDiscard] = useState(false);
  const changed = target && (matter.id !== target.id || matter.client !== target.client || matter.title !== target.title);
  const entry = target && !changed && communicationEntry(target.id, channel, direction, day, note, today);
  const dirty = !!target && (!!direction || channel !== 'email' || day !== today || !!note || !!pending || !!header);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); event.returnValue = true; }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function clear() {
    setTarget(undefined);
    setChannel('email');
    setDirection('');
    setDay(today);
    setNote('');
    setHeader(undefined);
    setConfirmed(false);
    setError('');
    setDiscard(false);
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
    <button type="button" className="comm-launch" aria-haspopup="dialog" onClick={() => {
      setTarget({ id: matter.id, client: matter.client, title: matter.title });
      setDay(today);
      setSaved('');
      modal.current?.showModal();
    }}><span aria-hidden="true">+</span> Log communication</button>
    <span role="status">{saved === matter.id && 'Saved to shared history.'}</span>
    <dialog className="comm-dialog" ref={modal} aria-labelledby="communication-title"
      onCancel={event => { event.preventDefault(); cancel(); }}
      onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <h3 id="communication-title">Log communication</h3>
      <p className="comm-client">{target?.client}{target?.title && target.title !== target.client && ' · ' + target.title}</p>
      {changed && <p role="alert">The selected matter changed. Copy your draft before closing and reopen the intended file.</p>}
      <fieldset disabled={!!pending || !!changed || discard}>
        <div className="comm-fields">
          <label>Channel<select value={channel} onChange={e => {
            setChannel(e.target.value as Channel); setConfirmed(false); setHeader(undefined); setError('');
          }}>
            <option value="email">Email</option><option value="call">Call</option><option value="text">Text</option>
          </select></label>
          <label>Direction<select value={direction} onChange={e => { setDirection(e.target.value as Direction | ''); setConfirmed(false); }}>
            <option value="">Choose</option><option>Inbound</option><option>Outbound</option>
          </select></label>
          <label>Actual date<input type="date" max={today} value={day}
            onChange={e => { setDay(e.target.value); setConfirmed(false); setHeader(undefined); }}/></label>
        </div>
        {channel === 'email' && <div className="comm-import">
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
          <textarea autoComplete="off" rows={2} maxLength={280} value={note} placeholder="Up to 280 characters"
            onChange={e => { setNote(e.target.value); setConfirmed(false); }}/>
        </label>
        <div className="comm-preview">
          <strong>Shared history preview</strong>
          <p>{entry ? entry.summary : !direction ? 'Choose a direction.' : 'Check the matter and enter a valid date through today.'}</p>
        </div>
        <p>This entry sends no message and leaves the client check-in date unchanged.</p>
        <label className="comm-confirm"><input type="checkbox" checked={confirmed} disabled={!entry || !!header}
          onChange={e => setConfirmed(e.target.checked)}/>I checked the matter, date and shared entry.</label>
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
