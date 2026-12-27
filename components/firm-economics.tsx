'use client';

import { FeeMatch } from './fee-match';
import { useMemo, useState } from 'react';
import { paymentRows, summarizeAmounts, type AmountRow } from '@/lib/firm-economics';
import { buildSourceKpis } from '@/lib/kpi';
import { useMissionControl } from '@/lib/store';

type Open = (id: string, section: 'Details' | 'Money', task: undefined, focus: string) => void;
type View = 'projected' | 'tracked' | 'sources';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 });
const cents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const display = (value: number | null) => value === null ? 'Unknown' : (Number.isInteger(value) ? dollars : cents).format(value);
const days = (value: number | null) => value === null ? '—' : value + 'd';

function Rows({ rows, open, source = false }: { rows: AmountRow[]; open: Open; source?: boolean }) {
  return <div className="firm-rows">
    {rows.map(({ matter, amount, payment }) => (
      <button key={payment?.id ?? matter.id} type="button" onClick={() => payment
        ? open(matter.id, 'Money', undefined, 'matter-payment-' + payment.id)
        : open(matter.id, 'Details', undefined, source ? 'matter-source-type' : 'matter-projected-value')}>
        <span><b>{matter.client}</b><small>{matter.title}</small></span>
        <span>{payment ? payment.status : matter.stage}
          <small>{payment ? payment.next || 'Check status' : matter.sourceType?.trim() || 'Source missing'} · {matter.owner || 'Unassigned'}</small>
        </span>
        <strong data-gap={amount == null}>{amount === undefined ? 'Check value' : amount === null ? 'Missing' : display(amount)}</strong>
      </button>
    ))}
  </div>;
}

export function FirmEconomics({ today, open }: { today: string; open: Open }) {
  const { matters, money, milestones } = useMissionControl();
  const sources = useMemo(() => buildSourceKpis(matters, milestones, today), [matters, milestones, today]);
  const projections = useMemo(() => sources.flatMap(group => group.projections), [sources]);
  const { tracked, inactive } = useMemo(() => paymentRows(matters, money), [matters, money]);
  const [view, select] = useState<View>();
  const [gapsOnly, setGapsOnly] = useState(false);
  const projected = summarizeAmounts(projections);
  const entries = summarizeAmounts(tracked);
  const noSource = sources.find(group => !group.source);
  const sourceCount = sources.length - (noSource ? 1 : 0);
  const rows = view === 'tracked' ? tracked : projections;
  const metrics = [
    { key: 'projected', label: 'Projected value', value: projected.count ? display(projected.total) : 'No matters', ...projected },
    { key: 'tracked', label: 'Payment entries', value: entries.count ? display(entries.total) : 'No entries', ...entries },
    { key: 'sources', label: 'Source performance', value: sourceCount + (sourceCount === 1 ? ' source' : ' sources'),
      count: projected.count, recorded: projected.count - (noSource?.matterCount ?? 0) },
  ] as const;
  const selected = metrics.find(metric => metric.key === view);
  const showGaps = gapsOnly && selected && selected.count > selected.recorded;

  return <section className="firm-economics" aria-labelledby="firm-economics-title">
    <header>
      <h2 id="firm-economics-title">Open pipeline</h2>
      <p>Totals use recorded amounts on open matters. Projections and payment entries can overlap. Neither total measures fees earned or cash collected.</p>
    </header>
    <div className="firm-metrics">
      {metrics.map(({ key, label, value, count, recorded }) => (
        <div key={key} className="firm-metric">
        <button type="button" aria-expanded={view === key} aria-controls="firm-breakdown"
          onClick={() => { select(view === key ? undefined : key); setGapsOnly(false); }}>
          <span>{label}</span>
          <strong>{value}</strong>
          <small>{recorded} of {count} {key === 'tracked' ? count === 1 ? 'entry' : 'entries' : count === 1 ? 'matter' : 'matters'}

          </small>
        </button>
        {count > recorded && <button className="firm-missing" type="button"
          aria-label={'Show '+(count-recorded)+' missing · '+label} aria-controls="firm-breakdown"
          onClick={()=>{
            select(key);setGapsOnly(true);
            requestAnimationFrame(()=>document.querySelector<HTMLElement>('#firm-breakdown h3')?.focus());
          }}>{count-recorded} missing</button>}
        </div>
      ))}
    </div>
    <div id="firm-breakdown" hidden={!selected}>
      {selected && <>
        <div className="firm-tools">
          <h3 tabIndex={-1}>{view === 'sources' ? 'Projected value by source' : view === 'tracked' ? 'Payment follow-up' : 'Projected value by matter'}</h3>
          {selected.count > selected.recorded && <label>
            <input type="checkbox" checked={gapsOnly} onChange={event => setGapsOnly(event.target.checked)}/>
            {view === 'sources' ? 'Missing sources only' : 'Missing amounts only'}
          </label>}
        </div>
        {!selected.count ? <p>{view === 'tracked' ? 'No payment entries on open matters.' : 'No open matters.'}</p>
          : view === 'sources' ? <>
            <p>Expand a source type to see average times and review its files. A dash means no dates to compare.</p>
            {sources.filter(group => !showGaps || !group.source).map(group => (
              <details className="firm-source" key={group.source}>
                <summary>
                  <b>{group.source || 'Source missing'}</b>
                  <span>{group.projectedCount} of {group.matterCount} with a projection</span>
                  <strong>{display(group.pipelineValue)}</strong>
                </summary>
                <p>Lead to signing {days(group.avgLeadToSign)} · File age {days(group.avgFileAge)} · Records to demand {days(group.avgRecordsToDemand)} · Demand to offer {days(group.avgDemandToOffer)}</p>
                <Rows rows={group.projections} open={open} source/>
              </details>
            ))}
          </> : <>
            <p>{view === 'tracked' ? 'Each row opens one payment entry. A matter can have several entries.' : 'Select a matter to review its projected value in Details.'}</p>
            <Rows rows={showGaps ? rows.filter(row => row.amount == null) : rows} open={open}/>
          </>}
      </>}
    </div>
    <FeeMatch today={today}/>
    {inactive.length > 0 && <details className="firm-inactive">
      <summary>Payment follow-up on closed or inactive files ({inactive.length})</summary>
      <p>These entries are excluded from the open pipeline. Archived files are hidden.</p>
      <Rows rows={inactive} open={open}/>
    </details>}
  </section>;
}
