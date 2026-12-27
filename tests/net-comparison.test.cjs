const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readCents, blankOffer, estimateNet, compareOffers } = require('../lib/net-comparison');
const { makeScenario, SEEDS } = require('./scenarios/seeds.cjs');

const current = { gross: '$42,000.09', fee: '14000.03', costs: '1500', liens: '6500.50', other: '100' };
const zeros = { gross: '0', fee: '0', costs: '0', liens: '0', other: '0' };

test('all entries must be explicit, including zero deductions', () => {
  assert.deepEqual(Object.values(blankOffer()), ['', '', '', '', '']);
  assert.equal(estimateNet(zeros).net, 0);
  for (const key of Object.keys(zeros)) {
    const partial = { ...zeros, [key]: ' ' };
    const { estimates, difference } = compareOffers(current, partial);
    assert.deepEqual(estimates[1].missing, [key]);
    assert.equal(estimates[1].net, null);
    assert.equal(difference, null);
    assert.equal(compareOffers(partial, current).difference, null);
  }
});

test('independent offer inputs produce signed differences in integer cents', () => {
  const hypothetical = { ...current, gross: '42100.10', costs: '1510', liens: '6501' };
  assert.equal(estimateNet(current).net, 1989956);
  assert.equal(compareOffers(current, hypothetical).difference, 8951);
  assert.equal(compareOffers(hypothetical, current).difference, -8951);
  assert.equal(compareOffers(current, current).difference, 0);
  assert.equal(estimateNet({ ...zeros, gross: '.3', costs: '0.10', other: '.21' }).net, -1);
});

test('invalid deductions suppress totals and comparisons', () => {
  for (const fee of ['12,34', '$', '.', '10.009', '-1', '1e3', '30%', 'Infinity', '1 234', '1000000000000']) {
    const result = compareOffers({ ...current, fee }, current);
    assert.deepEqual(result.estimates[0].invalid, ['fee']);
    assert.equal(result.estimates[0].net, null);
    assert.equal(result.difference, null);
  }
});

test('largest supported totals stay within safe integer cents', () => {
  const max = '999,999,999,999.99';
  const one = readCents(max);
  assert.equal(one, 99999999999999);
  const { difference } = compareOffers({ gross: '0', fee: max, costs: max, liens: max, other: max }, { ...zeros, gross: max });
  assert.equal(difference, one * 5);
  assert.ok(Number.isSafeInteger(difference));
});

for (const seed of SEEDS) test('settlement ' + seed + ' keeps proposals conditional and expenses separate from the fee basis', () => {
  const { input, expected } = makeScenario(seed).jobs.settlement;
  const offer = {
    ...zeros, gross: String(input.gross), method: 'gross', percent: String(input.feePercent),
    fee: '999.99', costs: '987', liens: '654',
    costItems: [{ label: 'Records', amount: '100.16' }, { label: 'Filing', amount: (input.costs - 100.16).toFixed(2) }],
    lienItems: [{ label: 'Clinic', amount: String(input.lien), status: 'proposed', reduction: String(input.reduction) }],
  };
  const result = compareOffers(offer, { ...offer, method: 'after-costs' });
  const [before, after] = result.estimates;
  assert.equal(before.fee, expected.grossFee * 100);
  assert.equal(after.fee, expected.afterCostsFee * 100);
  assert.equal(before.net, expected.conservativeNet * 100);
  assert.equal(before.conservativeLiens, input.lien * 100);
  assert.equal(before.possibleLiens, (input.lien - input.reduction) * 100);
  assert.equal(before.possibleNet, expected.grossNet * 100);
  assert.equal(after.possibleNet, expected.afterCostsNet * 100);
  assert.equal(after.net, (expected.afterCostsNet - input.reduction) * 100);
  assert.equal(result.difference, (expected.grossFee - expected.afterCostsFee) * 100);
  assert.equal(result.possibleDifference, result.difference);
  const confirmed = estimateNet({ ...offer, lienItems: [{ ...offer.lienItems[0], status: 'confirmed' }] });
  assert.equal(confirmed.net, before.possibleNet);
  assert.equal(confirmed.net, confirmed.possibleNet);
});

test('percentage fees round half up to one cent and retain precision for very large operands', () => {
  const fee = (gross, percent) => estimateNet({ ...zeros, method: 'gross', gross, percent }).fee;
  assert.equal(fee('.01', '50'), 1);
  assert.equal(fee('.01', '49.999999'), 0);
  assert.equal(fee('1.50', '33%'), 50);
  assert.equal(fee('999999999999.99', '99.999999'), 99999998999999);
  assert.equal(fee('999999999999.99', '100'), 99999999999999);
  assert.equal(fee('10', '0'), 0);
  for (const percent of ['100.000001', '123.4', '-1', '3e1', '1/3', '1.1234567', '%', '.']) {
    assert.equal(fee('100', percent), 'invalid');
  }
  assert.equal(estimateNet({ ...zeros, method: 'gross' }).net, null);
  assert.equal(estimateNet({ ...zeros, method: 'after-costs', percent: '30', costs: '5' }).net, null);
  assert.equal(estimateNet({ ...zeros, method: 'after-costs', percent: '30', costs: '' }).net, null);
});

test('line totals replace summary amounts and separate proposed savings from confirmed savings', () => {
  const result = estimateNet({ ...zeros, gross: '100.10', fee: '10.01', other: '.09', liens: '500', costs: '30',
    costItems: [{ amount: '.10' }, { amount: '.99' }],
    lienItems: [
      { amount: '10.50', status: 'none', reduction: '5' },
      { amount: '20.50', status: 'confirmed', reduction: '3.01' },
      { amount: '27.13', status: 'proposed', reduction: '4.53' },
    ],
  });
  assert.equal(result.costs, 109);
  assert.equal(result.liens, 5813);
  assert.equal(result.confirmed, 301);
  assert.equal(result.proposed, 453);
  assert.equal(result.conservativeLiens, 5512);
  assert.equal(result.possibleLiens, 5059);
  assert.equal(result.net, 3379);
  assert.equal(result.possibleNet, 3832);
});

test('item totals and comparisons stay unknown when a line, reduction or fee basis is invalid or missing', () => {
  for (const partial of [
    { costItems: [] }, { lienItems: [] }, { costItems: [{ amount: '' }] },
    { costItems: [{ amount: '999999999999.99' }, { amount: '.01' }] },
    { lienItems: [{ amount: '500', status: 'confirmed', reduction: '500.01' }] },
    { lienItems: [{ amount: '500', status: 'proposed', reduction: '' }] },
    { lienItems: [{ amount: '', status: 'none', reduction: '' }] },
    { lienItems: [{ amount: '500', status: 'proposed', reduction: '-1' }] },
  ]) {
    const result = compareOffers(zeros, { ...zeros, ...partial });
    assert.equal(result.estimates[1].net, null);
    assert.equal(result.estimates[1].possibleNet, null);
    assert.equal(result.difference, null);
    assert.equal(result.possibleDifference, null);
  }
});
