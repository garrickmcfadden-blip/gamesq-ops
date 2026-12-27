'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { buildDeskIndex, searchDesk, searchKey } from '@/lib/desk-search';
import { useMissionControl } from '@/lib/store';

export const views = {
  queue: 'Today', directory: 'Matters', mission: 'Case file', agenda: 'Agenda', review: 'Firm review',
} as const;
export type View = keyof typeof views;
const paths = {
  queue:'M3 5h18v15H3z M3 10h18 M8 3v4 M16 3v4 M7 15l2 2 4-4',
  directory:'M3 6a2 2 0 012-2h5l2 3h7a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z M3 11h18',
  mission:'M6 3h9l4 4v14H5V3z M14 3v5h5 M9 12h6 M9 16h5',
  agenda:'M7 6h14 M7 12h14 M7 18h14 M3 6h.1 M3 12h.1 M3 18h.1',
  review:'M4 4v16h17 M8 16v-5 M13 16V6 M18 16V9',
  search:'M17 10a7 7 0 11-14 0 7 7 0 0114 0 M15 15l6 6',
  add:'M12 5v14 M5 12h14',
  close:'M5 5l14 14 M19 5L5 19',
  arrow:'M4 12h15 M13 6l6 6-6 6',
};
export function Icon({name}:{name:keyof typeof paths}) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7"><path d={paths[name]}/></svg>;
}

const commands = [
  { key: 'new' as const, label: 'New task' },
  ...Object.entries(views).map(([key, label]) => ({ key: key as View, label })),
].map(action => ({ ...action, reason: '', description: 'Workspace action' }));

export function DeskSearch({open,go,add}:{
  open:(id:string,taskId?:string)=>void;
  go:(view:View)=>void;
  add:()=>void;
}) {
  const {matters,contacts,tasks}=useMissionControl();
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const [query,setQuery]=useState('');
  const [selection,setSelection]=useState<string | null>();
  const [visible,setVisible]=useState(false);

  function launch() {
    if (document.querySelector('dialog[open]')) return;
    setQuery('');setSelection(undefined);setVisible(true);
    dialog.current?.showModal();
    input.current?.focus();
  }
  useEffect(()=>{
    function key(e:KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase()!=='k') return;
      if(document.querySelector('dialog[open]') && !dialog.current?.open)return;
      e.preventDefault();
      if(dialog.current?.open)dialog.current.close();else launch();
    }
    document.addEventListener('keydown',key);
    return ()=>document.removeEventListener('keydown',key);
  },[]);
  const data = useMemo(() => visible ? buildDeskIndex(matters, contacts, tasks) : [],
    [matters, contacts, tasks, visible]);
  const choices = useMemo(() => {
    if (!visible) return [];
    const key = searchKey(query);
    if (query.trim() && !key) return [];
    const matches = searchDesk(data, query);
    const actions = commands.filter(a => searchKey(a.label).includes(key)).map(a => ({
      ...a, score: searchKey(a.label) === key ? 95 : 0,
    }));
    return key ? [...matches, ...actions].sort((a, b) => b.score - a.score) : [...actions, ...matches];
  }, [data, query, visible]);

  // Only a new query gets an automatic selection. A refresh can reorder the list
  // or remove a file while the user is on a call. Never follow its old row number.
  const tied = query.trim() !== '' && choices.length > 1 && choices[0].score === choices[1].score;
  const index = selection === undefined ? (tied ? -1 : 0) : choices.findIndex(c => c.key === selection);
  const active = choices[index];
  useEffect(() => {
    if (!visible) return;
    if (selection === undefined) setSelection(active?.key ?? null);
    if (active) document.getElementById('result-' + index)?.scrollIntoView({ block: 'nearest' });
    else document.getElementById('desk-results')?.scrollTo(0, 0);
  }, [active, index, visible, selection]);

  // A phone keyboard may cover part of 100dvh. Keep the search box and the
  // scrollable results together in the portion of the screen still visible.
  useEffect(() => {
    const viewport = window.visualViewport, panel = dialog.current;
    if (!visible || !viewport || !panel) return;
    const fit = () => {
      panel.style.setProperty('--desk-height', viewport.height + 'px');
      panel.style.setProperty('--desk-top', viewport.offsetTop + 'px');
    };
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, [visible]);

  function choose(choice: typeof active | undefined) {
    if (!choice || !dialog.current?.open) return;
    dialog.current.close();
    if ('matterId' in choice) open(choice.matterId, choice.taskId);
    else if (choice.key === 'new') add();
    else go(choice.key);
  }
  const needsChoice = !active && choices.length > 0;
  return <>
    <button type="button" className="workspace-search-trigger" onClick={launch} aria-label="Search workspace" aria-keyshortcuts="Meta+K Control+K"><Icon name="search"/><span>Search</span><kbd>⌘ K</kbd></button>
    <dialog ref={dialog} aria-label="Search workspace" className="desk-dialog desk-search" onClose={event=>{if (!event.currentTarget.open) {setVisible(false);setQuery('');}}}>
      <div className="desk-input"><Icon name="search"/>
        <input ref={input} type="text" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false}
          enterKeyHint="go" role="combobox" aria-expanded={visible} aria-label="Find a case or action"
          aria-controls="desk-results" aria-autocomplete="list" aria-describedby={needsChoice ? 'desk-choose' : undefined}
          aria-activedescendant={active ? 'result-' + index : undefined} placeholder="Client, phone, claim or task" value={query}
          onChange={e=>{setSelection(undefined);setQuery(e.target.value);}}
          onKeyDown={e=>{
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            if(e.key==='ArrowUp'||e.key==='ArrowDown'){
              e.preventDefault();
              const next = e.key === 'ArrowDown' ? Math.min(index + 1, choices.length - 1)
                : index < 0 ? choices.length - 1 : Math.max(0, index - 1);
              setSelection(choices[next]?.key ?? null);
            } else if(e.key==='Enter'){e.preventDefault();choose(active);}
          }}/>
        <button type="button" aria-label="Close search" onClick={()=>dialog.current?.close()}><Icon name="close"/></button>
      </div>
      {needsChoice && <p id="desk-choose" role="status">
        {tied ? 'Multiple matches. Add a full crash date or claim, or choose a row with ↑ ↓ or a tap.'
          : 'Results changed. Choose a row with ↑ ↓ or a tap.'}
      </p>}
      <div role="listbox" id="desk-results" aria-label="Search results">
        {choices.map((c,i)=><div role="option" key={c.key} id={'result-'+i} aria-selected={index===i} onClick={()=>choose(c)}>
          <span><b><bdi>{c.label}</bdi></b><small>
            {c.reason && <span className="desk-reason">{c.reason}</span>}
            {c.description}
          </small></span><Icon name="arrow"/>
        </div>)}
      </div>
      {visible && !choices.length && <p role="status">No match. Check the spelling or use Matters to include archived files.</p>}
      <footer>
        <span aria-live="polite">{choices.length} {choices.length === 1 ? 'result' : 'results'}</span>
        {active ? ' · ↑ ↓ to move · Enter to open' : needsChoice ? ' · ↑ ↓ to select or tap a row' : ''} · Esc to close
      </footer>
    </dialog>
  </>;
}
