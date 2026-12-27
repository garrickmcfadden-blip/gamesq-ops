'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { identityClaim, identityName, identityPeers, prettyCrash, type IdentityCheck, type IdentityPeer } from '@/lib/file-identity';
import { useAttorneyView } from './auth-gate';

type Props={current:IdentityCheck;index:ReadonlyMap<string,IdentityCheck>};

function RecordLine({item,reason}:{item:IdentityCheck|IdentityPeer;reason:string}) {
  const {matter,day,fileRef}=item;
  const archived=matter.archived || matter.status?.toLowerCase()==='archived';
  const dateMatch='crash' in item ? item.crash : undefined;
  return <div className="compare-line" data-current={!dateMatch}>
    <div>
      <small>{reason}</small>
      <strong><bdi>{identityName(matter.client) || 'Name missing'}</bdi></strong>
      {matter.title && matter.title!==matter.client && <span><bdi>{matter.title}</bdi></span>}
    </div>
    <div data-different={dateMatch==='different'}>
      <small>{dateMatch==='different'?'Different crash date':dateMatch==='same'?'Same crash date':'Crash date'}</small>
      <strong>{day?<time dateTime={day}>{prettyCrash(day)}</time>:'Date unknown'}</strong>
    </div>
    <div>
      <small>Claim</small>
      <strong><bdi>{identityClaim(matter.claimNumber) || 'Claim missing'}</bdi></strong>
    </div>
    <div>
      <small>File <bdi>{fileRef}</bdi></small>
      <strong>{archived?'Archived':matter.status?.trim()||'Status missing'}</strong>
    </div>
  </div>;
}

function Comparison({current,index,close}:Props & {close:()=>void}) {
  const title=useId();
  const modal=useRef<HTMLDialogElement>(null);
  const pin=useRef<HTMLDivElement>(null);
  const [limit,setLimit]=useState(8);
  const peers=identityPeers(index,current.matter.id).sort((a,b)=>Number(b.open)-Number(a.open));
  useEffect(()=>{
    const node=modal.current!;
    const origin=document.activeElement;
    node.showModal();
    const selected=pin.current!;
    // Extra-long names and very short screens need the entire scroll area.
    const resize=()=>{selected.dataset.pin=String(selected.offsetHeight <= window.innerHeight*.44);};
    const size=new ResizeObserver(resize);
    size.observe(selected);
    window.addEventListener('resize',resize);
    resize();
    return ()=>{
      size.disconnect();
      window.removeEventListener('resize',resize);
      node.close();
      if(origin instanceof HTMLElement && origin.isConnected)origin.focus({preventScroll:true});
    };
  },[]);
  return <dialog ref={modal} className="compare-modal" aria-labelledby={title}
    onCancel={event=>{event.preventDefault();close();}}>
    <div className="compare-pin" ref={pin}>
      <header>
        <div>
          <span>File check · Read only</span>
          <h2 id={title}>Compare files</h2>
        </div>
        <button type="button" onClick={close}>Close</button>
      </header>
      <RecordLine item={current} reason="Selected file"/>
    </div>
    <div className="compare-list">
      <p>One client can have several crashes. A claim can cover several people. Check the original file before making changes.</p>
      <h3>{peers.length} other {peers.length===1?'file':'files'} · {current.openOverlap} open</h3>
      {peers.slice(0,limit).map(peer=><RecordLine key={peer.matter.id} item={peer}
        reason={peer.byName ? peer.byClaim?'Same name and claim':'Same name':'Same claim'}/>)}
      {peers.length>limit && <button type="button" onClick={()=>setLimit(n=>n+12)}>More files · {peers.length-limit} remaining</button>}
      <p>Matches use the full name or claim number on loaded files. A shared detail alone cannot identify a person. File references help distinguish these rows.</p>
    </div>
  </dialog>;
}

export function CompareFiles({current,index}:Props) {
  const attorney=useAttorneyView();
  const [open,setOpen]=useState(false);
  if(!attorney || !current.overlap) return null;
  return <div className="compare-start">
    <span>Crash · {current.day?prettyCrash(current.day):'Date unknown'} · File <bdi>{current.fileRef}</bdi></span>
    <b>{[current.byName>0 && 'Same name · '+current.byName, current.byClaim>0 && 'Same claim · '+current.byClaim].filter(Boolean).join(' / ')}</b>
    <button type="button" aria-haspopup="dialog" onClick={()=>setOpen(true)}>
      Compare files <span>{current.overlap+1}</span>
    </button>
    {open && createPortal(<Comparison current={current} index={index} close={()=>setOpen(false)}/>,document.body)}
  </div>;
}
