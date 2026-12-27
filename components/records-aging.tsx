'use client';

import { useMemo, useState } from 'react';
import { useAttorneyView } from '@/components/auth-gate';
import { historyDate } from '@/lib/matter-history';
import { defaultOrderDays, recordsAging, type AgeGroup, type RecordsRow } from '@/lib/records-aging';
import { receiptIndex } from '@/lib/receipt-review';
import { useMissionControl } from '@/lib/store';

type Actions = { open: (id: string) => void; onTask: (id: string) => void };
type Props = Actions & { today: string };

function Order({ row, open, onTask }: Actions & { row: RecordsRow }) {
  return <article data-matter-id={row.matterId} aria-label={row.client}>
    <div className="records-age">
      <strong>{row.days !== undefined ? row.days + (row.days === 1 ? ' day' : ' days')
        : row.dateIssue === 'future' ? 'Future date' : row.dateIssue === 'invalid' ? 'Invalid date' : 'No date'}</strong>
      {row.day && <time dateTime={row.day}>{historyDate(row.day)}</time>}
    </div>
    <div className="records-case">
      <h3>{row.client}</h3>
      {row.claim && row.claim !== row.client && <small>{row.claim}</small>}
      <p>Owner · <b>{row.owner}</b></p>
      <p>Next · {row.next || 'Verify the next step'}</p>
    </div>
    <div className="records-items">
      <div className="records-flags">
        <span data-complete={row.recordsComplete}>Records {row.recordsComplete ? 'complete' : 'unconfirmed'}</span>
        <span data-complete={row.billsComplete}>Bills {row.billsComplete ? 'complete' : 'unconfirmed'}</span>
      </div>
      {!row.providers.length && <p>No provider contact on file.</p>}
      {row.providers.map(provider => <div key={provider.name} className="records-provider">
        <p>Provider · <b>{provider.name}</b></p>
        {provider.requests.length ? provider.requests.map((request, i) => <div key={i}>
          <p>Waiting on · <b>{request.subject}</b></p>
          {request.next && request.next !== row.next && <p>{request.next}</p>}
        </div>) : <p>No waiting item matched by name.</p>}
      </div>)}
    </div>
    <div className="records-buttons">
      <button type="button" aria-label={'Dates & records for ' + row.client} onClick={() => open(row.matterId)}>Dates &amp; records</button>
      <button type="button" aria-label={'Add dated task for ' + row.client} onClick={() => onTask(row.matterId)}>Add dated task</button>
    </div>
  </article>;
}

export function RecordsAging(props: Props) {
  const attorney = useAttorneyView();
  return attorney ? <AgingPanel {...props}/> : null;
}

function AgingPanel({ today, open, onTask }: Props) {
  const { matters, milestones, contacts, waitingOn } = useMissionControl();
  const [days, setDays] = useState(String(defaultOrderDays));
  const [owner, setOwner] = useState('');
  const [group, setGroup] = useState<AgeGroup>('over');
  const [limit, setLimit] = useState(5);
  const threshold = /^\d+$/.test(days) ? Number(days) : NaN;
  const valid = Number.isSafeInteger(threshold);
  const report = useMemo(() => recordsAging({ matters, milestones, contacts, waitingOn }, today,
    valid ? threshold : defaultOrderDays, owner), [matters, milestones, contacts, waitingOn, today, valid, threshold, owner]);
  const checks=useMemo(()=>{
    const byFile=receiptIndex(matters,{milestones,contacts,waitingOn},today);
    return matters.flatMap(matter=>{
      const review=byFile.get(matter.id);
      if(!review?.conflicts.length||owner&&owner!==(matter.owner.trim()||'Unassigned'))return [];
      return [{matter,review}];
    }).sort((a,b)=>a.matter.client.localeCompare(b.matter.client));
  },[matters,milestones,contacts,waitingOn,today,owner]);
  const period = threshold + (threshold === 1 ? ' day' : ' days');
  const options: [AgeGroup, string][] = [['over', 'Over ' + period], ['within', period + ' or less'], ['unknown', 'Date unknown']];
  const rows = report?.[group] || [];
  return <section className="records-aging" aria-labelledby="records-aging-title">
    <header>
      <div>
        <h2 id="records-aging-title">Records and bills by age</h2>
        {report && <p>{report.activeCount} open matters checked · {owner && report.scopeCount + ' for ' + owner + ' · '}
          {report.completeCount} marked complete for both</p>}
      </div>
      <div className="records-filters">
        <label>Days since first order
          <input type="number" inputMode="numeric" min={0} step={1} value={days} aria-invalid={!valid}
            onChange={e => { setDays(e.target.value); setLimit(5); }}/>
        </label>
        <label>Owner
          <select value={owner} onChange={e => { setOwner(e.target.value); setLimit(5); }}>
            <option value="">All owners</option>
            {owner && !report?.owners.includes(owner) && <option>{owner}</option>}
            {report?.owners.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
    </header>
    {!!checks.length&&<details className="receipt-discrepancies">
      <summary>Check completion marks · {checks.length} {checks.length===1?'file':'files'}</summary>
      <p>Across all order dates, these open provider requests overlap a checked category. Check whether the request still applies.</p>
      <ul>{checks.map(({matter,review})=><li key={matter.id}>
        <div><strong>{matter.client} · {matter.claimNumber||matter.title}</strong>
          {review.conflicts.map(c=><p key={c.id}>{c.provider} · {c.subject} · {c.categories.join(' and ')} marked complete</p>)}
        </div>
        <button type="button" onClick={()=>open(matter.id)}>Check file →</button>
      </li>)}</ul>
    </details>}
    {!valid ? <p className="records-message" role="alert">Enter a whole number of days, starting at zero.</p>
      : !report ? <p className="records-message" role="alert">Could not verify today’s date. Check order dates in each file.</p>
      : <>
        <div role="group" className="records-tabs" aria-label="First order age">
          {options.map(([id, label]) => <button type="button" key={id} aria-pressed={group === id}
            onClick={() => { setGroup(id); setLimit(5); }}>{label} <strong>{report[id].length}</strong></button>)}
        </div>
        <p className="records-note" role="status">{group === 'unknown'
          ? 'Check whether an order was placed. These files have no usable first order date.'
          : 'Days since the first order on each file. Individual provider requests may be newer. Verify receipt separately.'}</p>
        {rows.slice(0, limit).map(row => <Order key={row.matterId} row={row} open={open} onTask={onTask}/>)}
        {!rows.length && <p className="records-message">No matching matters in this group.</p>}
        {rows.length > limit && <button type="button" className="records-more" onClick={() => setLimit(n => n + 10)}>
          Show more ({rows.length - limit} remaining)
        </button>}
      </>}
  </section>;
}
