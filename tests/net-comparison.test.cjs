const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readCents, blankOffer, estimateNet, compareOffers } = require('../lib/net-comparison');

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
