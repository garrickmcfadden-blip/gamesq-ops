'use client';

import { useEffect, useRef, useState } from 'react';
import { useMissionControl } from '@/lib/store';
import { parseMoneyAmount } from '@/lib/create-verified';
import { isOpenMatter } from '@/lib/open-matter';
import type { Matter } from '@/lib/types';
import { blankIntake, hasIntakeChanges, type IntakeFields } from './matter-intake';
import { useEntrySave } from './save-guard';

// The draft and any unverified write share the lifetime of the signed-in tab.
// Inspecting a possible match must not turn a retry into a second insert.
export function useIntake() {
  const { createMatter, createContact, matters } = useMissionControl();
  const [draft, setDraft] = useState(blankIntake);
  const [shown, setShown] = useState(false);
  const [savedId, setSavedId] = useState('');
  const saved = savedId ? matters.find(m => m.id === savedId) : undefined;
  const write = useEntrySave();
  const snapshot = useRef<IntakeFields>();
  const contactWrite = useEntrySave();
  const [contactFor, setContactFor] = useState('');
  const [checkId, setCheckId] = useState('');
  const started = useRef('');
  const unconfirmed = write.failed || contactWrite.failed;
  const saving = write.busy || (!!contactFor && !contactWrite.failed);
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
    if (!shown) focus(unconfirmed ? '.intake-recovery button' : '#directory-intake');
    else focus('#intake-toggle');
  }

  function reset() {
    snapshot.current = undefined;
    started.current = '';
    write.reset();
    contactWrite.reset();
    setContactFor('');
    setDraft(blankIntake());
    setShown(false);
  }

  function finish(id: string) {
    reset();
    setSavedId(id);
    focus('#intake-confirmed');
  }

  function discard() {
    if (saving) return;
    reset();
    // A lost contact receipt could still mean the contact was inserted.
    // Keep the verified file accessible without claiming the contact is absent.
    if (contactFor) setCheckId(contactFor);
    focus(contactFor ? '#intake-confirmed' : '#intake-toggle');
  }

  function saveContact() {
    const original = snapshot.current;
    if (!contactFor || !original || contactWrite.busy) return;
    const file = matters.find(m => m.id === contactFor);
    void contactWrite.submit(async id => {
      if (!file || file.archived || file.client !== original.client || file.title !== original.title ||
          (file.claimNumber || '') !== original.claimNumber) return false;
      return createContact({
        id, matterId: contactFor, name: original.client, role: 'client',
        phone: original.clientPhone.trim(), email: original.clientEmail.trim(),
      });
    }, () => finish(contactFor));
  }

  // The existing contact writer checks the loaded matter list. Wait for the
  // confirmed file to render. A failure needs an explicit, same-ID retry.
  useEffect(() => {
    if (!contactFor || started.current === contactFor) return;
    started.current = contactFor;
    saveContact();
  });

  function submit() {
    if (saving || invalid || !draft.title.trim() || !draft.client.trim()) return;
    if (contactFor) {
      if (contactWrite.failed) saveContact();
      return;
    }
    const original = snapshot.current ?? {
      ...draft, client: draft.client.trim(), title: draft.title.trim(), claimNumber: draft.claimNumber.trim(),
    };
    snapshot.current = original;
    const { clientPhone, clientEmail, ...matter } = original;
    let saved = '';
    void write.submit(async id => {
      saved = id;
      return createMatter({ ...matter, id });
    }, () => {
      setCheckId('');
      if (!clientPhone.trim() && !clientEmail.trim()) return finish(saved);
      setSavedId(saved);
      setContactFor(saved);
    });
  }

  return {
    draft, change: (next: IntakeFields) => { if (!snapshot.current) setDraft(next); },
    shown, toggle, hide: () => setShown(false), invalid, submit, discard, saved, forget: () => setSavedId(''),
    dirty: dirty || write.locked || !!contactFor, unconfirmed, saving, contactPending: !!contactFor,
    checkContact: !!checkId && savedId === checkId,
  };
}

export function IntakeNext({matter, open, addContact, follow, dismiss, checkContact}: {
  checkContact: boolean;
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
        'No open task yet. Choose Set follow-up and enter a due date for the team schedule.'}</p>
      {checkContact && <p role="alert">Contact save unconfirmed. Verify the saved contacts after a refresh before adding another.</p>}
      {contact && <p className="intake-contact-confirmed">Client contact on file</p>}
      <div>
        {active && !task && <button type="button" className="intake-schedule" onClick={follow}>Set follow-up</button>}
        {active && !contact && !checkContact && <button type="button" onClick={addContact}>Add client contact</button>}
        <button type="button" onClick={open}>Open file <span aria-hidden="true">→</span></button>
      </div>
    </div>
  </section>;
}
