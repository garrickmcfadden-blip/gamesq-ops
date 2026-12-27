'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAttorneyView } from './auth-gate';
import { ConfirmationDialog } from './confirmation-dialog';
import {
  blankOffer, compareOffers, readCents, readPercent, readReduction,
  type Entry, type Estimate, type FeeMethod, type LienLine, type Offer,
} from '@/lib/net-comparison';
import '@/app/net-comparison.css';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const dollars = (cents: number) => currency.format(cents / 100);
const amount = (entry: Entry) => typeof entry === 'number' ? dollars(entry) : entry === null ? 'Unknown' : 'Check entry';
const names = ['Current offer', 'Hypothetical offer'];
const methods = { flat: 'Flat fee', gross: '% before costs', 'after-costs': '% after costs' };
const emptyComparison = () => [blankOffer(), blankOffer()];
type ComparisonResult = ReturnType<typeof compareOffers>;
type Category = 'costs' | 'liens';
type Confirm = { title: string; message: string; confirmLabel: string; action: () => void };
type PairProps = {
  offers: Offer[];
  estimates: Estimate[];
  update: (index: number, changes: Partial<Offer>) => void;
  confirm: (request: Confirm) => void;
};

function netText(result: Estimate, possible = false) {
  const value = possible ? result.possibleNet : result.net;
  if (value === null) return result.invalid.length ? 'Check entries' : 'Incomplete';
  return value < 0 ? dollars(-value) + ' shortfall' : dollars(value);
}

function changeText(value: number) {
  if (!value) return 'equal';
  return dollars(Math.abs(value)) + (value > 0 ? ' higher' : ' lower');
}

// Compare two different axes explicitly. A proposed reduction changes a
// single offer's proceeds, independently of fees or the competing offer.
function LienEffect({estimates}:{estimates:Estimate[]}) {
  const deltas=estimates.map(e=>e.possibleNet===null||e.net===null?null:e.possibleNet-e.net);
  if(!deltas.some(v=>v!==null&&v>0))return null;
  const [first,second]=deltas;
  const effect=first!==null && first===second
    ? 'Either offer would leave the client '+dollars(first)+' more.'
    : deltas.map((n,i)=>n!==null&&n>0?names[i]+' · '+dollars(n)+' more.':'').filter(Boolean).join(' ');
  return <p className="net-lien-effect"><b>Only if the proposed lien reductions are accepted</b> {effect} Conservative figures exclude that increase.</p>;
}

function explainBasis(offers: Offer[], estimates: Estimate[]) {
  const before = offers.findIndex(o => o.method === 'gross');
  const after = offers.findIndex(o => o.method === 'after-costs');
  if (before < 0 || after < 0) return '';
  const a = estimates[before], b = estimates[after];
  if (a.gross !== b.gross || a.costs !== b.costs || typeof b.costs !== 'number' ||
    typeof a.fee !== 'number' || typeof b.fee !== 'number' ||
    readPercent(offers[before].percent ?? '') !== readPercent(offers[after].percent ?? '')) return '';
  const savings = a.fee - b.fee;
  if (!savings) return 'Both fee methods give the same rounded fee. Costs are deducted once.';
  return 'Taking ' + dollars(b.costs) + ' in costs first reduces the fee basis from ' + amount(a.basis) +
    ' to ' + amount(b.basis) + '. The fee falls by ' + dollars(savings) + '. Costs are deducted once.';
}

function EntryInput({ name, value, onChange, percent = false, invalid = false, disabled = false }: {
  name: string; value: string; onChange: (value: string) => void;
  percent?: boolean; invalid?: boolean; disabled?: boolean;
}) {
  const error = !disabled && (invalid || (percent ? readPercent(value) : readCents(value)) === 'invalid');
  return <span className="net-input">
    <span aria-hidden="true">{percent ? '%' : '$'}</span>
    <input aria-label={name + (percent ? ' percentage' : ' in dollars')} type="text" inputMode="decimal"
      autoComplete="off" spellCheck={false} value={disabled ? '' : value} disabled={disabled}
      aria-invalid={error} onChange={event => onChange(event.target.value)} />
  </span>;
}

function FeeTerms({ offers, estimates, update }: Omit<PairProps, 'confirm'>) {
  const hasRate = offers.some(offer => offer.method && offer.method !== 'flat');
  return <>
    <div className="net-pair">
      <span>Fee method</span>
      {offers.map((offer, i) => <select key={i} aria-label={names[i] + ' · Fee method'}
        value={offer.method || 'flat'} onChange={e => update(i, { method: e.target.value as FeeMethod })}>
        {Object.entries(methods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>)}
    </div>
    <div className="net-pair">
      <span>Attorney fee{hasRate && <small>Before costs uses the gross offer. After costs subtracts case costs first.</small>}</span>
      {offers.map((offer, i) => {
        const { basis, fee } = estimates[i];
        const rate = offer.method && offer.method !== 'flat';
        return <div key={i}>
          <EntryInput name={names[i] + ' · Attorney fee'} value={rate ? offer.percent ?? '' : offer.fee}
            percent={rate} onChange={v => update(i, rate ? { percent: v } : { fee: v })} />
          {rate && <small className="net-fee">
            {typeof basis === 'number' && basis < 0 ? <span className="net-error">Costs exceed gross. Check the fee basis.</span> :
              <>Fee <b>{amount(fee)}</b> on {amount(basis)}</>}
          </small>}
        </div>;
      })}
    </div>
  </>;
}

function DeductionPair({ kind, offers, estimates, update, confirm }: PairProps & { kind: Category }) {
  const [active, setActive] = useState(-1);
  const id = useId();
  const liens = kind === 'liens';
  const label = liens ? 'Estimated liens' : 'Case costs';
  const noun = liens ? 'Lien' : 'Cost';
  const selected = offers[active];
  const rows = liens ? selected?.lienItems : selected?.costItems;

  function edit(i: number) {
    const offer = offers[i];
    if (liens && !offer.lienItems) {
      update(i, { lienItems: [{ label: '', amount: offer.liens, status: 'none', reduction: '' }] });
    } else if (!liens && !offer.costItems) {
      update(i, { costItems: [{ label: '', amount: offer.costs }] });
    }
    setActive(active === i && rows ? -1 : i);
  }

  function changeLine(index: number, patch: Partial<LienLine>) {
    if (liens) update(active, { lienItems: selected.lienItems!.map((row, i) => i === index ? { ...row, ...patch } : row) });
    else update(active, { costItems: selected.costItems!.map((row, i) => i === index ? { ...row, ...patch } : row) });
  }

  function add() {
    if (liens) update(active, { lienItems: [...selected.lienItems!, { label: '', amount: '', status: 'none', reduction: '' }] });
    else update(active, { costItems: [...selected.costItems!, { label: '', amount: '' }] });
    const index = rows?.length;
    requestAnimationFrame(() => document.getElementById(id + '-label-' + index)?.focus());
  }

  function remove(index: number) {
    if (liens) update(active, { lienItems: selected.lienItems!.filter((_, i) => i !== index) });
    else update(active, { costItems: selected.costItems!.filter((_, i) => i !== index) });
    requestAnimationFrame(() => document.getElementById(id + '-add')?.focus());
  }

  function useTotal() {
    const total = estimates[active][kind];
    const text = typeof total === 'number' ? (total / 100).toFixed(2) : '';
    confirm({
      title: 'Use one total for ' + kind + '?',
      message: names[active] + ' will lose its item details' + (liens ? ' and reductions' : '') + '. ' +
        (text ? 'The full amount will be ' + amount(total) + '.' : 'The incomplete amount will be blank.'),
      confirmLabel: 'Use one total',
      action: () => {
        update(active, liens ? { lienItems: undefined, liens: text } : { costItems: undefined, costs: text });
        setActive(-1);
      },
    });
  }

  return <>
    <div className="net-pair net-deduction">
      <span>{label}{liens && <small>Use the full amount before reductions.</small>}</span>
      {offers.map((offer, i) => {
        const items = liens ? offer.lienItems : offer.costItems;
        const expanded = !!items && active === i;
        const action = items ? (expanded ? 'Hide' : 'Edit') : 'Itemize';
        return <div key={i}>
          {items ? <div className="net-subtotal">{amount(estimates[i][kind])}</div> :
            <EntryInput name={names[i] + ' · ' + label} value={offer[kind]} onChange={v => update(i, { [kind]: v })}/>}
          <button type="button" className="net-itemize" aria-label={action + ' ' + kind + ' for ' + names[i]}
            aria-expanded={expanded} aria-controls={expanded ? id : undefined} onClick={() => edit(i)}>
            {action} {kind}{items && ' (' + items.length + ')'}
          </button>
        </div>;
      })}
    </div>
    {rows && <fieldset className="net-editor" id={id}>
      <legend className="sr-only">{names[active]} · {label}</legend>
      <div className="net-editor-heading">
        <strong>{names[active]} · {label}</strong>
        <button type="button" onClick={useTotal}>Use one total</button>
      </div>
      {liens && <p>Only confirmed reductions increase the conservative net. Proposed reductions affect the possible net.</p>}
      {rows.map((row, index) => {
        const lien = liens ? selected.lienItems![index] : undefined;
        const prefix = names[active] + ' · ' + noun + ' ' + (index + 1);
        return <div className={'net-line' + (liens ? ' net-lien' : '')} key={index}>
          <label>{noun} {index + 1} · Optional label
            <input type="text" id={id + '-label-' + index} aria-label={prefix + ' label'} value={row.label}
              autoComplete="off" spellCheck={false} onChange={event => changeLine(index, { label: event.target.value })}/>
          </label>
          <label>Full amount
            <EntryInput name={prefix + ' amount'} value={row.amount} onChange={amount => changeLine(index, { amount })}/>
          </label>
          {lien && <>
            <label>Reduction status
              <select aria-label={prefix + ' reduction status'} value={lien.status}
                onChange={event => changeLine(index, { status: event.target.value as LienLine['status'],
                  reduction: event.target.value === 'none' ? '' : lien.reduction })}>
                <option value="none">None</option>
                <option value="proposed">Proposed</option>
                <option value="confirmed">Confirmed</option>
              </select>
            </label>
            <label>Reduction
              <EntryInput name={prefix + ' reduction'} value={lien.reduction} disabled={lien.status === 'none'}
                invalid={readReduction(lien) === 'invalid'} onChange={reduction => changeLine(index, { reduction })}/>
            </label>
          </>}
          <button className="net-remove" type="button" aria-label={'Remove ' + prefix} onClick={() => remove(index)}>Remove</button>
        </div>;
      })}
      {!rows.length && <p>Add a line or use one total. Enter 0 if there are no {kind}.</p>}
      <div className="net-editor-actions">
        <button id={id + '-add'} type="button" onClick={add}
          aria-label={'Add ' + noun.toLowerCase() + ' for ' + names[active]}>+ Add {noun.toLowerCase()}</button>
        <button type="button" onClick={() => setActive(-1)}>Done</button>
      </div>
    </fieldset>}
  </>;
}

function Balances({ estimates, difference, possibleDifference, offers }: ComparisonResult & { offers: Offer[] }) {
  const hasReductions = estimates.some(e => e.proposed || e.confirmed);
  const explanation = explainBasis(offers, estimates);
  return <div className="net-balances" role="status" aria-atomic="true">
    <div className="net-pair net-head" aria-hidden="true"><span>Estimated client net</span>{names.map(name => <strong key={name}>{name}</strong>)}</div>
    {hasReductions && <>
      <div className="net-pair"><span>Confirmed reductions</span>
        {estimates.map((e, i) => <div key={i}>{typeof e.liens === 'number' ? amount(e.confirmed) : 'Unknown'}</div>)}
      </div>
      <div className="net-pair"><span>Proposed reductions</span>
        {estimates.map((e, i) => <div key={i}>{typeof e.liens === 'number' ? amount(e.proposed) : 'Unknown'}</div>)}
      </div>
      <div className="net-pair net-lien-balance"><span>Liens if proposals are accepted</span>
        {estimates.map((e, i) => <div key={i}>{amount(e.possibleLiens)}</div>)}
      </div>
    </>}
    {[false, true].map(possible => <div className={'net-pair net-totals' + (possible ? ' net-possible' : '')} key={String(possible)}>
      <span>{possible ? 'Possible net' : 'Conservative net'}<small>{possible ? 'If proposals are accepted' : 'Confirmed reductions only'}</small></span>
      {estimates.map((e, i) => <strong key={i} className={(e[possible ? 'possibleNet' : 'net'] ?? 0) < 0 ? 'net-shortfall' : undefined}>
        <span className="sr-only">{names[i]} </span>{netText(e, possible)}
      </strong>)}
    </div>)}
    <p className="net-difference">{difference === null
      ? 'Complete both offers to compare estimated proceeds.'
      : 'Hypothetical conservative net is ' + changeText(difference) + '.' +
        (possibleDifference === null || difference === possibleDifference ? '' : ' Possible net is ' + changeText(possibleDifference) + '.')}</p>
    <LienEffect estimates={estimates}/>
    {explanation && <p className="net-explanation">{explanation}</p>}
  </div>;
}

export function NetComparison() {
  const attorney = useAttorneyView();
  return attorney ? <Comparison /> : null;
}

function Comparison() {
  const id = useId();
  const [offers, setOffers] = useState(emptyComparison);
  const [request, confirm] = useState<Confirm | null>(null);
  const result = compareOffers(offers[0], offers[1]);
  const { estimates } = result;
  const update = (index: number, changes: Partial<Offer>) =>
    setOffers(old => old.map((offer, i) => i === index ? { ...offer, ...changes } : offer));
  const props = { offers, estimates, update, confirm };
  function copy() {
    const action = () => setOffers(([current]) => [current, structuredClone(current)]);
    if (!Object.values(offers[1]).some(Boolean)) action();
    else confirm({ title: 'Replace the hypothetical offer?', message: 'Copy all current amounts, fee terms and item details into the hypothetical offer.', confirmLabel: 'Replace offer', action });
  }

  return <section className="net-comparison" aria-labelledby={id}>
    <header>
      <div><p className="net-eyebrow">Draft worksheet · USD</p><h3 id={id}>Compare client net</h3></div>
    </header>
    <p className="net-help">Leave unknowns blank. Enter 0 only if none. This draft clears when you leave Money or switch matters.</p>
    <div className="net-pair net-head">
      <button type="button" aria-label="Copy current to hypothetical" onClick={copy}>Copy current to hypothetical <span aria-hidden="true">→</span></button>
      {names.map(name => <strong key={name}>{name}</strong>)}
    </div>
    <div className="net-pair">
      <span>Gross offer</span>
      {offers.map((offer, i) => <EntryInput key={i} name={names[i] + ' · Gross offer'} value={offer.gross} onChange={gross => update(i, { gross })}/>)}
    </div>
    <FeeTerms {...props}/>
    <DeductionPair kind="costs" {...props}/>
    <DeductionPair kind="liens" {...props}/>
    <div className="net-pair">
      <span>Other obligations</span>
      {offers.map((offer, i) => <EntryInput key={i} name={names[i] + ' · Other obligations'} value={offer.other} onChange={other => update(i, { other })}/>)}
    </div>
    {estimates.some(e => e.invalid.length > 0) && <p className="net-error" role="alert">
      {estimates.map((e, i) => e.invalid.length > 0 && <strong key={i}>{names[i]} · Check {e.invalid.join(', ')}. </strong>)}
      Use nonnegative dollars with up to 12 whole digits and two decimals per total. Enter a rate from 0 to 100 with up to six decimals. A reduction cannot exceed its lien.
    </p>}
    <Balances {...result} offers={offers}/>
    <div className="net-tools">
        <button type="button" onClick={() => confirm({ title: 'Clear both offers?', message: 'This clears all entered figures, fee terms and item details.', confirmLabel: 'Clear both', action: () => setOffers(emptyComparison()) })}>Clear both</button>
        <button type="button" className="net-print" onClick={() => window.print()}>Print worksheet</button>
      </div>
    <Worksheet offers={offers} result={result}/>
    {request && <ConfirmationDialog {...request} onCancel={() => confirm(null)} onConfirm={() => { request.action(); confirm(null); }}/>}
  </section>;
}

// A direct child of body is the only printable surface while the worksheet is
// mounted. Its inputs are the two drafts only, with no access to the case file.
function Worksheet({ offers, result }: { offers: Offer[]; result: ComparisonResult }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    document.body.classList.add('net-print-active');
    setTarget(document.body);
    return () => document.body.classList.remove('net-print-active');
  }, []);
  if (!target) return null;
  const { estimates, difference, possibleDifference } = result;
  const explanation = explainBasis(offers, estimates);
  const row = (label: string, get: (result: Estimate, offer: Offer) => ReactNode, emphasis = false) =>
    <tr className={emphasis ? 'net-ledger-total' : undefined}><th scope="row">{label}</th>
      {estimates.map((estimate, i) => <td key={i}>{get(estimate, offers[i])}</td>)}
    </tr>;
  return createPortal(<article className="net-worksheet">
    <p>Draft · USD</p>
    <h1>Settlement worksheet</h1>
    <p>Estimates only. Verify fee terms, expenses and lien balances before relying on these figures.</p>
    <table>
      <thead><tr><th scope="col">Terms and deductions</th>{names.map(n => <th key={n} scope="col">{n}</th>)}</tr></thead>
      <tbody>
        {row('Gross offer', e => amount(e.gross))}
        {row('Fee method', (_, o) => {
          if (!o.method || o.method === 'flat') return 'Flat fee';
          const rate = readPercent(o.percent || '');
          return (typeof rate === 'number' ? String(rate / 1_000_000) : 'Unknown ') + methods[o.method];
        })}
        {row('Fee basis', (e, o) => !o.method || o.method === 'flat' ? '—' : amount(e.basis))}
        {row('Attorney fee', e => amount(e.fee))}
        {row('Case costs', e => amount(e.costs))}
        {row('Full liens', e => amount(e.liens))}
        {row('Confirmed reductions', e => typeof e.liens === 'number' ? amount(e.confirmed) : 'Unknown')}
        {row('Other obligations', e => amount(e.other))}
        {row('Conservative net', e => netText(e), true)}
        {row('Proposed reductions', e => typeof e.liens === 'number' ? amount(e.proposed) : 'Unknown')}
        {row('Liens if accepted', e => amount(e.possibleLiens))}
        {row('Possible net', e => netText(e, true), true)}
      </tbody>
    </table>
    {difference !== null && possibleDifference !== null && <p>Hypothetical conservative net is {changeText(difference)}. Possible net is {changeText(possibleDifference)}.</p>}
    <LienEffect estimates={estimates}/>
    {explanation && <p>{explanation}</p>}
    <p>Conservative net includes confirmed reductions only. Possible net assumes all proposed reductions are accepted. Case costs are deducted once. Percentage fees round to the nearest cent, with half cents rounded up.</p>
    {offers.map((offer, i) => (offer.costItems?.length || offer.lienItems?.length) ? <section key={i}>
      <h2>{names[i]} · Item details</h2>
      <table><thead><tr><th scope="col">Item</th><th scope="col">Amount</th><th scope="col">Reduction</th></tr></thead>
        <tbody>
          {offer.costItems?.map((item, index) => <tr key={'cost' + index}>
            <th scope="row">Cost {index + 1}{item.label && ' · ' + item.label}</th><td>{amount(readCents(item.amount))}</td><td>—</td>
          </tr>)}
          {offer.lienItems?.map((item, index) => <tr key={'lien' + index}>
            <th scope="row">Lien {index + 1}{item.label && ' · ' + item.label}</th>
            <td>{amount(readCents(item.amount))}</td>
            <td>{item.status === 'none' ? 'None' : (item.status === 'confirmed' ? 'Confirmed' : 'Proposed') + ' · ' + amount(readReduction(item))}</td>
          </tr>)}
        </tbody>
      </table>
    </section> : null)}
  </article>, target);
}
