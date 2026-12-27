'use client';

import { useRef, useState } from 'react';
import { useMissionControl } from '@/lib/store';
import { parseMoneyAmount } from '@/lib/create-verified';
import { isOpenMatter } from '@/lib/open-matter';
import type { Matter } from '@/lib/types';
import { blankIntake, hasIntakeChanges, type IntakeFields } from './matter-intake';
import { useEntrySave } from './save-guard';

// The draft and any unverified write share the lifetime of the signed-in tab.
// Inspecting a possible match must not turn a retry into a second insert.
export function useIntake() {
  const { createMatter, matters } = useMissionControl();
  const [draft, setDraft] = useState(blankIntake);
  const [shown, setShown] = useState(false);
  const [savedId, setSavedId] = useState('');
  const saved = savedId ? matters.find(m => m.id === savedId) : undefined;
  const write = useEntrySave();
  const snapshot = useRef<IntakeFields>();
  const dirty = hasIntakeChanges(draft);
  const invalid = parseMoneyAmount(draft.projectedValue) === undefined;

  const focus = (selector: string) => requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el || document.querySelector('dialog[open]')) return;
    el.focus({preventScroll:true});
    el.scrollIntoView({block:'nearest'});
  });

  function toggle() {
    setShown(!shown);
    if (!shown) focus(write.failed ? '.intake-recovery h3' : '#directory-intake');
    else focus('#intake-toggle');
  }

  function discard() {
    if (write.busy) return;
    snapshot.current = undefined;
    write.reset();
    setDraft(blankIntake());
    setShown(false);
    focus('#intake-toggle');
  }

  function submit() {
    if (write.busy || invalid || !draft.title.trim() || !draft.client.trim()) return;
    const original = snapshot.current ?? {
      ...draft, client: draft.client.trim(), title: draft.title.trim(), claimNumber: draft.claimNumber.trim(),
    };
    snapshot.current = original;
    let saved = '';
    void write.submit(async id => {
      saved = id;
      return createMatter({ ...original, id });
    }, () => {
      snapshot.current = undefined;
      setDraft(blankIntake());
      setSavedId(saved);
      setShown(false);
      focus('#intake-confirmed');
    });
  }

  return {
    draft, change: (next: IntakeFields) => { if (!snapshot.current) setDraft(next); },
    shown, toggle, hide: () => setShown(false), invalid, submit, discard, saved, forget: () => setSavedId(''),
    dirty: dirty || write.locked, unconfirmed: write.failed, saving: write.busy,
  };
}

export function IntakeNext({matter, open, addContact, follow, dismiss}: {
  matter: Matter; open: () => void; addContact: () => void; follow: () => void; dismiss: () => void;
}) {
  const { contacts, tasks } = useMissionControl();
  const contact = contacts.some(c => c.matterId === matter.id && c.role === 'client');
  const task = tasks.some(t => t.matterId === matter.id && t.status !== 'done');
  const active = isOpenMatter(matter);
  return <section id="intake-confirmed" className="intake-next" tabIndex={-1} aria-label="Saved intake">
    <div className="intake-receipt">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9.5"/><path d="m7.5 12 3 3 6-6" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
      <div>
        <p role="status">Matter saved</p>
        <h2>{matter.client}</h2>
        <p>{[matter.title !== matter.client ? matter.title : '', matter.claimNumber, matter.owner, matter.stage].filter(Boolean).join(' · ')}</p>
      </div>
      <button type="button" aria-label="Dismiss saved intake" onClick={dismiss}>×</button>
    </div>
    <div className="intake-finish">
      <p>{!active ? 'This file is outside the open queue.' :
        task ? 'Open task on file. Check the details before adding another.' :
        'No open task yet. Choose a due date to put the next step on the team schedule.'}</p>
      <div>
        {active && !task && <button type="button" className="intake-schedule" onClick={follow}>Set follow-up</button>}
        {active && !contact && <button type="button" onClick={addContact}>Add client contact</button>}
        <button type="button" onClick={open}>Open file <span aria-hidden="true">→</span></button>
      </div>
    </div>
  </section>;
}
