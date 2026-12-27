'use client';

import { useEffect, useRef, useState } from 'react';
import type { Matter } from '@/lib/types';
import { useMissionControl } from '@/lib/store';

type Draft = { id: string; body: string; status: 'draft' | 'saving' | 'uncertain' };
type Notes = Record<string, Draft>;

// This state belongs to the signed-in workspace, never the selected matter or disk.
export function useNoteDrafts() {
  const { createMatterNote } = useMissionControl();
  const [notes, setNotes] = useState<Notes>({});
  const pending = useRef(new Set<string>());
  const hasDrafts = Object.keys(notes).length > 0;

  useEffect(() => {
    if (!hasDrafts) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDrafts]);

  function discard(key: string, id: string) {
    if (pending.current.has(key)) return;
    setNotes(previous => {
      if (previous[key]?.id !== id) return previous;
      const next = { ...previous };
      delete next[key];
      return next;
    });
  }
  function edit(key: string, body: string) {
    if (pending.current.has(key)) return;
    const id = notes[key]?.id || crypto.randomUUID();
    if (!body) { discard(key,id); return; }
    setNotes(previous => ({ ...previous, [key]: { id, body, status:'draft' } }));
  }
  async function save(key: string) {
    const draft = notes[key];
    if (!draft?.body.trim() || pending.current.has(key)) return;
    pending.current.add(key);
    const status = (value: Draft['status']) => setNotes(previous =>
      previous[key]?.id === draft.id ? {...previous,[key]:{...draft,status:value}} : previous);
    status('saving');
    let saved = false;
    try {
      saved = await createMatterNote({ id:draft.id, matterId:key, body:draft.body });
    } finally {
      pending.current.delete(key);
      if (saved) discard(key,draft.id);
      else status('uncertain');
    }
  }
  return {notes, hasDrafts, edit, save, discard};
}
type Drafts = ReturnType<typeof useNoteDrafts>;

export function DraftShelf({drafts, matters, open, editing}:{
  drafts: Drafts; matters: Matter[]; open:(key:string)=>void; editing?: string;
}) {
  const keys = Object.keys(drafts.notes).filter(key => key !== editing);
  if (!keys.length) return null;
  return <section className="note-shelf" aria-label="Unfinished notes">
    {keys.map(key => {
      const file = matters.find(m => m.id === key);
      const draft = drafts.notes[key];
      const state = draft.status === 'uncertain' ? 'Check note' : draft.status === 'saving' ? 'Saving note' : 'Resume note';
      return <button type="button" key={key} disabled={!file} onClick={()=>open(key)}>
        <span>{state} · <b>{file?.client || 'File unavailable'}</b>{file?.claimNumber ? ' · '+file.claimNumber : ''}</span>
        <span aria-hidden="true">↗</span>
      </button>;
    })}
    <span>Private to this tab until saved. Refreshing clears drafts.</span>
  </section>;
}

export function NoteEditor({matter, drafts, confirmDiscard}:{
  matter:Matter; drafts:Drafts; confirmDiscard:(action:()=>void)=>void;
}) {
  const key = matter.id;
  const note = drafts.notes[key];
  const busy = note?.status === 'saving';
  const uncertain = note?.status === 'uncertain';
  return <section className="note-editor" aria-label="Matter note editor">
    <label htmlFor="matter-note-editor">Note for {matter.client}</label>
    <p id="note-visibility">Saved notes are shared with the team. Drafts stay in this tab until you refresh or sign out.</p>
    <textarea id="matter-note-editor" aria-label="Matter note" aria-describedby="note-visibility"
      placeholder="Matter note" readOnly={busy||uncertain} value={note?.body || ''}
      onChange={e=>drafts.edit(key,e.target.value)}/>
    {uncertain && <p role="alert">Save unconfirmed. Your draft is here. Retry uses the same note ID to prevent a duplicate.</p>}
    <div>
      <button type="button" disabled={!note?.body.trim()||busy} onClick={()=>void drafts.save(key)}>
        {busy?'Saving…':uncertain?'Retry note save':'Add Note'}
      </button>
      {note && <button type="button" disabled={busy} onClick={()=>confirmDiscard(()=>drafts.discard(key,note.id))}>Discard note</button>}
    </div>
  </section>;
}
