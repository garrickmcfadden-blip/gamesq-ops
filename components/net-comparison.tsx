'use client';

import { useId, useState } from 'react';
import { useAttorneyView } from './auth-gate';
import { blankOffer, compareOffers, netFields, type NetField } from '@/lib/net-comparison';
import '@/app/net-comparison.css';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const dollars = (cents: number) => currency.format(cents / 100);
const names = ['Current offer', 'Hypothetical offer'];
const emptyComparison = () => [blankOffer(), blankOffer()];

export function NetComparison() {
  const attorney = useAttorneyView();
  return attorney ? <Comparison /> : null;
}

function Comparison() {
  const id = useId();
  const [offers, setOffers] = useState(emptyComparison);
  const { estimates, difference } = compareOffers(offers[0], offers[1]);
  const hasError = estimates.some(result => result.invalid.length > 0);

  function update(index: number, field: NetField, value: string) {
    setOffers(old => old.map((offer, i) => i === index ? { ...offer, [field]: value } : offer));
  }

  return <section className="net-comparison" aria-labelledby={id}>
    <header>
      <h3 id={id}>Compare client net</h3>
      <button type="button" onClick={() => setOffers(emptyComparison())}>Clear both</button>
    </header>
    <p id={id + '-help'}>Enter dollars for each offer, including fees. Leave unknowns blank. Enter 0 only if none. Figures clear when you leave this tab or change matters.</p>
    <div className="net-pair net-head" aria-hidden="true">
      <span>USD</span>{names.map(name => <strong key={name}>{name}</strong>)}
    </div>
    {netFields.map(([field, label]) =>
      <div className="net-pair" key={field}>
        <span>{label}</span>
        {offers.map((offer, i) => {
          const invalid = estimates[i].invalid.includes(field);
          return <input key={i} type="text" inputMode="decimal" autoComplete="off" spellCheck={false}
            aria-label={names[i] + ' · ' + label + ' in dollars'} aria-invalid={invalid}
            aria-describedby={id + (invalid ? '-error' : '-help')}
            value={offer[field]} onChange={event => update(i, field, event.target.value)} />;
        })}
      </div>
    )}
    {hasError && <p id={id + '-error'} className="net-error" role="alert">
      Enter a nonnegative dollar amount with up to 12 whole digits and two decimal places.
    </p>}
    <div role="status" aria-atomic="true">
      <div className="net-pair net-totals">
        <span>Estimated client net</span>
        {estimates.map(({ net, invalid }, i) => <div key={i}>
          <span className="sr-only">{names[i]} </span>
          {net === null ? (invalid.length ? 'Check entries' : 'Incomplete') :
            net < 0 ? <strong className="net-error">{dollars(-net)} shortfall</strong> : <strong>{dollars(net)}</strong>}
        </div>)}
      </div>
      <p className="net-difference">{difference === null
        ? 'Complete both offers to compare estimated proceeds.'
        : difference === 0 ? 'Both estimates are equal.'
        : 'Hypothetical net is ' + dollars(Math.abs(difference)) + (difference > 0 ? ' higher.' : ' lower.')}</p>
    </div>
  </section>;
}
