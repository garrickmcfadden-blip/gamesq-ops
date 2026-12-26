'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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

const normalize = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');

export function DeskSearch({open,go,add}:{
  open:(id:string,taskId?:string)=>void;
  go:(view:View)=>void;
  add:()=>void;
}) {
  const {matters,contacts,tasks}=useMissionControl();
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const [query,setQuery]=useState('');
  const [index,setIndex]=useState(0);
  const [visible,setVisible]=useState(false);

  function launch() {
    if (document.querySelector('dialog[open]')) return;
    setQuery('');setIndex(0);setVisible(true);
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
  const data=useMemo(()=>{
    if (!visible) return [];
    const extra=new Map<string,string[]>();
    const append=(id:string,s:string)=>{const items=extra.get(id)||[];items.push(s);extra.set(id,items);};
    for(const c of contacts)if(c.matterId)append(c.matterId,[c.name,c.phone,c.email].join(' '));

    return matters.filter(m=>!m.archived).map(m=>({
      m, client:normalize(m.client), tokens:[m.client,m.title,m.claimNumber,m.adjusterName,m.adjusterPhone,...(extra.get(m.id)||[])].map(s=>normalize(s||''))
    }));
  },[matters,contacts,visible]);
  const q=normalize(query);
  const matches=data.filter(d=>d.tokens.some(s=>s.includes(q))).sort((a,b)=>Number(b.client.startsWith(q))-Number(a.client.startsWith(q)) || a.m.client.localeCompare(b.m.client));
  const clients = new Map(data.map(({m}) => [m.id, m.client]));
  const matchingTasks = q ? tasks.filter(t => t.status !== 'done' && clients.has(t.matterId) &&
    normalize(t.title).includes(q)).map(t=>({
      label:t.title, desc:['Open task', clients.get(t.matterId), t.owner].filter(Boolean).join(' · '),
      run:()=>open(t.matterId, t.id),
    })) : [];
  const actions=[{label:'New task',run:add},...Object.entries(views).map(([v,label])=>({label,run:()=>go(v as View)}))].filter(a=>normalize(a.label).includes(q));
  const choices=[
    ...matches.map(({m})=>({label:m.client,desc:[m.title,m.claimNumber,m.stage,m.status].filter(Boolean).join(' · '),run:()=>open(m.id)})),
    ...matchingTasks,
    ...actions.map(a=>({...a,desc:'Workspace action'}))
  ];
  if(!q)choices.unshift(...choices.splice(matches.length));
  const choose=(i:number)=>{
    if(!choices[i])return;
    dialog.current?.close();
    choices[i].run();
  };
  useEffect(()=>{
    if(visible)document.getElementById('result-'+index)?.scrollIntoView({block:'nearest'});
  },[index,visible,query]);
  return <>
    <button type="button" className="workspace-search-trigger" onClick={launch} aria-label="Search workspace" aria-keyshortcuts="Meta+K Control+K"><Icon name="search"/><span>Search</span><kbd>⌘ K</kbd></button>
    <dialog ref={dialog} aria-label="Search workspace" className="desk-dialog desk-search" onClose={event=>{if (!event.currentTarget.open) {setVisible(false);setQuery('');}}}>
      <div className="desk-input"><Icon name="search"/>
        <input ref={input} type="text" autoComplete="off" spellCheck={false} role="combobox" aria-expanded={visible} aria-label="Find a case or action" aria-controls="desk-results" aria-autocomplete="list" aria-activedescendant={choices[index]?'result-'+index:undefined} placeholder="Client, phone, claim or task" value={query}
          onChange={e=>{setIndex(0);setQuery(e.target.value);}}
          onKeyDown={e=>{
            if (e.nativeEvent.isComposing) return;
            if(e.key==='ArrowUp'||e.key==='ArrowDown'){
              e.preventDefault();setIndex(i=>Math.max(0,Math.min(choices.length-1,i+(e.key==='ArrowDown'?1:-1))));
            } else if(e.key==='Enter'){e.preventDefault();choose(index);}
          }}/>
        <button type="button" aria-label="Close search" onClick={()=>dialog.current?.close()}><Icon name="close"/></button>
      </div>
      <div role="listbox" id="desk-results" aria-label="Search results">
        {visible && choices.map((c,i)=><div role="option" key={i} id={'result-'+i} aria-selected={index===i} onClick={()=>choose(i)}>
          <span><b>{c.label}</b><small>{c.desc}</small></span><Icon name="arrow"/>
        </div>)}
      </div>
      {!choices.length&&<p role="status">No match. Check the spelling or use Matters to include archived files.</p>}
      <footer>{choices.length} results · ↑ ↓ to move · Enter to open · Esc to close</footer>
    </dialog>
  </>;
}
