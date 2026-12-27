const test = require('node:test');
const assert = require('node:assert/strict');
const { openProjections, paymentRows, summarizeAmounts } = require('../lib/firm-economics');
const { buildSourceKpis } = require('../lib/kpi');

const matter = (id, value, sourceType, status = 'Active') => ({ id, value, sourceType, status });
const closed = [
  matter('c', '$500', 'Search', ' Closed '),
  matter('d', '$600', 'Search', 'Declined'),
  matter('e', '$700', 'Search', 'FILE CLOSED'),
  matter('f', '$800', 'Search', 'Archived'),
  { ...matter('g', '$900', 'Search'), archived: true },
];

test('a blank projection is unknown, a recorded zero counts, and invalid text cannot supply a number', () => {
  const total = (...values) => summarizeAmounts(openProjections(values.map((value, i) => matter(i, value))));
  assert.deepEqual(total(), { count: 0, recorded: 0, total: null });
  assert.deepEqual(total(' ', '', 'about $5', '$1,2'), { count: 4, recorded: 0, total: null });
  assert.deepEqual(total('$0', '', '$0.00'), { count: 3, recorded: 2, total: 0 });
  assert.deepEqual(total('$1,000.10', '$0.20', '-$1,000', ''), { count: 4, recorded: 3, total: 0.3 });
});

test('source totals, timing and drill-down use the same open files, including unassigned sources', () => {
  const matters = [
    matter('a', '$140.01', 'Search'), matter('b', '', ' Search '),
    matter('h', '$0', 'Referral'), matter('i', '', '  '), matter('j', undefined),
    matter('k', '-$1', 'Unknown'), ...closed,
  ];
  const milestones = [
    { matterId: 'a', leadCreatedAt: '2026-04-01', retainerSignedAt: '2026-04-03' },
    { matterId: 'b', recordsFirstOrderedAt: '2026-04-01', demandSentAt: '2026-04-01', firstOfferAt: '2026-04-03' },
    { matterId: 'c', leadCreatedAt: '2025-01-01', retainerSignedAt: '2026-01-01' },
  ];
  const groups = buildSourceKpis(matters, milestones, '2026-04-10');
  assert.deepEqual(groups.map(g => [g.source, g.matterCount, g.projectedCount, g.pipelineValue]), [
    ['Search', 2, 1, 140.01], ['Referral', 1, 1, 0], ['Unknown', 1, 1, -1], ['', 2, 0, null],
  ]);
  const search = groups[0];
  assert.deepEqual(search.projections.map(row => row.matter.id), ['a', 'b']);
  assert.deepEqual([search.avgLeadToSign, search.avgFileAge, search.avgRecordsToDemand, search.avgDemandToOffer], [2, 7, 0, 2]);
  assert.deepEqual(summarizeAmounts(groups.flatMap(g => g.projections)), { count: 6, recorded: 3, total: 139.01 });
});

test('payment follow-up preserves each line, separates inactive files and omits archived or unmatched records', () => {
  const matters = [matter('a', '$99,000'), matter('b', ''), ...closed];
  const money = [
    ['a', '$0.10'], ['a', '$0.20'], ['a', '$0'], ['b', ''], ['b', 'invalid'],
    ...closed.map(m => [m.id, '$100']), ['unknown', '$500'],
  ].map(([matterId, amount], id) => ({ id, matterId, amount, status: 'Paid' }));
  const { tracked, inactive } = paymentRows(matters, money);
  assert.deepEqual(tracked.map(row => row.payment.id), [0, 1, 2, 3, 4]);
  assert.deepEqual(summarizeAmounts(tracked), { count: 5, recorded: 3, total: 0.3 });
  assert.deepEqual(inactive.map(row => row.matter.id), ['c', 'd', 'e', 'f']);
  assert.deepEqual(summarizeAmounts(tracked.slice(-2)), { count: 2, recorded: 0, total: null });
});
