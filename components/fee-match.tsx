'use client';

import { useState } from 'react';
import { reconcileFees } from '@/lib/fee-match';
import { useAttorneyView } from './auth-gate';

const whole = new Intl.NumberFormat('en-US');
const money = (amount:number)=>(amount<0?'−$':'$')+whole.format(Math.floor(Math.abs(amount)/100))+
  '.'+String(Math.abs(amount)%100).padStart(2,'0');
const issues = {
  'missing-deposit':'Check deposit', 'missing-book':'Check fee ledger', amount:'Amount differs', matched:'Matched',
};
const describe = (entry?:{day:string; cents:number})=>entry
  ? <>{money(entry.cents)}<small>{entry.day}</small></> : 'Missing';

// Keep these two independent extracts entirely inside this mounted view.
// No file IDs, database calls, storage, clipboard access or imported statement files.
function Worksheet({today,close}:{today:string;close:()=>void}) {
  const [start, setStart]=useState(today.slice(0,8)+'01');
  const [end, setEnd]=useState(today);
  const [ledger, setLedger]=useState('');
  const [deposits, setDeposits]=useState('');
  const [result,setResult]=useState<ReturnType<typeof reconcileFees>>();
  const [all,setAll]=useState(false);
  const [limit,setLimit]=useState(20);
  const ready = result?.ok ? result : undefined;
  const complete = ready && ready.matched===ready.rows.length;
  const rows=ready?.rows.filter(row=>all||complete||row.issue!=='matched') || [];
  function reset() { setResult(undefined);setAll(false);setLimit(20); }
  return <div className="fee-match" id="fee-worksheet">
    <p>Compare two independent lists of posted firm fees for the same period. Use one entry per receipt or refund, with a shared reference. Exclude client funds, advances and estimates.</p>
    <p><b>Use anonymous references only.</b> Leave out names and account numbers. This worksheet clears when you close it or leave Firm review.</p>
    <form autoComplete="off" onSubmit={event=>{
      event.preventDefault();
      setAll(false);setLimit(20);setResult(reconcileFees(ledger,deposits,start,end));
    }}>
      <div className="fee-inputs">
        <label>From<input type="date" required value={start} max={end || today} onChange={e=>{reset();setStart(e.target.value);}}/></label>
        <label>Through<input type="date" required value={end} min={start} max={today} onChange={e=>{reset();setEnd(e.target.value);}}/></label>
      </div>
      <p id="fee-format">Paste three columns without headers. Use a date, unique reference and amount, such as <code>{start || 'YYYY-MM-DD'} F17 850.00</code>. Enter refunds as negative amounts. Split combined deposits and resolve processing fees in your books first.</p>
      <div className="fee-inputs">
        <label>Fee ledger<textarea rows={4} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" required aria-describedby="fee-format" value={ledger} onChange={e=>{reset();setLedger(e.target.value);}}/></label>
        <label>Operating deposits<textarea rows={4} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" required aria-describedby="fee-format" value={deposits} onChange={e=>{reset();setDeposits(e.target.value);}}/></label>
      </div>
      <div className="fee-actions">
        <button type="submit">Compare receipts</button>
        <button type="button" onClick={close}>Clear and close</button>
      </div>
    </form>
    {result && !result.ok && <p role="alert">{result.error}</p>}
    {ready && <div className="fee-results">
      <div role="status" data-complete={!!complete}>
        <strong>{complete?'All supplied entries match':(ready.rows.length-ready.matched)+' to investigate'}</strong>
        <span>{ready.matched} of {ready.rows.length} references match · {start} through {end}</span>
      </div>
      <dl>
        <div><dt>Fee ledger</dt><dd>{money(ready.bookCents)}</dd></div>
        <div><dt>Deposits</dt><dd>{money(ready.depositCents)}</dd></div>
        <div><dt>Matched net fees</dt><dd>{money(ready.matchedCents)}</dd></div>
      </dl>
      <p>Matched net fees include refunds. A match requires the same reference and amount within the period. Posting days may differ. Only supplied rows are checked. Confirm completeness against your books and statement.</p>
      {!complete && ready.matched>0 && <label className="fee-toggle">
        <input type="checkbox" checked={all} onChange={e=>{setLimit(20);setAll(e.target.checked);}}/>Include matches
      </label>}
      <ul>
        {rows.slice(0,limit).map(row=><li key={row.ref}>
          <div><b>{row.ref}</b><small>{issues[row.issue]}</small></div>
          <div><small>Ledger</small>{describe(row.book)}</div>
          <div><small>Deposit</small>{describe(row.deposit)}</div>
        </li>)}
      </ul>
      {rows.length>limit && <button type="button" onClick={()=>setLimit(limit+20)}>Show more ({rows.length-limit})</button>}
    </div>}
  </div>;
}

export function FeeMatch({today}:{today:string}) {
  const attorney = useAttorneyView();
  const [shown,setShown] = useState(false);
  if(!attorney)return null;
  return <section className="fee-review" aria-label="Fee receipts">
    <button className="fee-open" type="button" aria-expanded={shown} aria-controls={shown?'fee-worksheet':undefined} onClick={()=>setShown(!shown)}>
      {shown ? 'Close and clear fee comparison' : 'Compare collected fees'} <span>{shown?'−':'+'}</span>
    </button>
    {shown && <Worksheet today={today} close={()=>{setShown(false);document.querySelector<HTMLButtonElement>('.fee-open')?.focus();}}/>}
  </section>;
}
