const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcileFees } = require('../lib/fee-match');

const start = '2028-02-01', end = '2028-02-29';
const first = start + ' A 1.00';
const compare = (ledger, deposits) => reconcileFees(ledger, deposits, start, end);

function rejects(result, reason) {
  assert.equal(result.ok, false);
  assert.deepEqual(Object.keys(result).sort(), ['error', 'ok']);
  assert.match(result.error, reason);
  assert.doesNotMatch(result.error, /[:;]|PRIVATE|2028-|1234\.56/);
}

test('fees and refunds match by exact reference and signed cents across inclusive posting dates', () => {
  const report = compare(
    '2028-02-01, Fee_1-A, +1234.56\r\n2028-02-12\tR7\t-34.5\r\n2028-02-29 Z 0\r\n',
    '2028-02-01   Z   -0.00\n2028-02-29,Fee_1-A,1234.56\n2028-02-14 R7 -34.50'
  );
  assert.deepEqual(report, {
    ok: true, bookCents: 120006, depositCents: 120006, matchedCents: 120006, matched: 3,
    rows: [
      { ref: 'Fee_1-A', book: { day: start, cents: 123456 }, deposit: { day: end, cents: 123456 }, issue: 'matched' },
      { ref: 'R7', book: { day: '2028-02-12', cents: -3450 }, deposit: { day: '2028-02-14', cents: -3450 }, issue: 'matched' },
      { ref: 'Z', book: { day: end, cents: 0 }, deposit: { day: start, cents: 0 }, issue: 'matched' },
    ],
  });
});

test('equal net totals do not erase missing references, case differences or mismatched amounts', () => {
  const report = compare(
    [first, start + ' X .10', start + ' Y .20', start + ' r -.01'].join('\n'),
    [start + ' a 1', start + ' Y .10', start + ' X .20', start + ' r -0.01'].join('\n')
  );
  assert.equal(report.bookCents, 129);
  assert.equal(report.depositCents, 129);
  assert.equal(report.matchedCents, -1);
  assert.equal(report.matched, 1);
  assert.deepEqual(report.rows.map(r => [r.ref, r.issue]), [
    ['A', 'missing-deposit'], ['X', 'amount'], ['Y', 'amount'], ['r', 'matched'], ['a', 'missing-book'],
  ]);
  assert.deepEqual(report.rows[0], { ref: 'A', issue: 'missing-deposit', book: { day: start, cents: 100 } });
  assert.deepEqual(report.rows[4], { ref: 'a', issue: 'missing-book', deposit: { day: start, cents: 100 } });
  assert.equal(report.rows[1].book.cents, 10);
  assert.equal(report.rows[1].deposit.cents, 20);
});

test('a one-day period accepts distinct opaque references up to 40 ASCII characters', () => {
  const refs = ['__proto__', 'constructor', '0', '00', 'A'.repeat(40)];
  const lines = refs.map(ref => start + ' ' + ref + ' 0.01').join('\n');
  const result = reconcileFees(lines, lines, start, start);
  assert.equal(result.matchedCents, 5);
  assert.deepEqual(result.rows.map(row => row.ref), refs);
});

test('invalid reporting periods and out-of-period or impossible dates reject the full comparison', () => {
  for (const day of ['', '2027-02-29', '0000-01-01', '2028-2-1', '2028-02-01T00:00:00Z']) {
    rejects(reconcileFees(first, first, day, end), /date/);
    rejects(reconcileFees(first, first, start, day), /date/);
  }
  rejects(reconcileFees(first, first, end, start), /end date/);
  rejects(compare(first + '\n2028-02-30 PRIVATE 1234.56', first), /Ledger row 2.*date/);
  for (const day of ['2028-01-31', '2028-03-01']) {
    rejects(compare(first, first + '\n' + day + ' PRIVATE 1234.56'), /Deposits row 2.*outside/);
  }
});

test('a blank input, incomplete record or duplicate on either side never yields partial totals', () => {
  rejects(compare('', first), /Ledger row 1/);
  rejects(compare(first, ' \t\n'), /Deposits row 1/);
  const entry = start + ' PRIVATE 1234.56';
  rejects(compare(first + '\n\n' + entry, first), /Ledger row 2/);
  rejects(compare(entry + '\n' + entry, first), /Ledger row 2.*duplicate reference/);
  rejects(compare(first, first + '\n' + entry + '\n' + end + ' PRIVATE -1'), /Deposits row 3.*duplicate reference/);
  for (const line of ['date,ref,amount', entry + ' extra', start + ',,PRIVATE,1234.56',
    start + ',PRIVATE,', start + ' PRIVATE', start + ' , , 6', start + ' ' + 'a'.repeat(41) + ' 1',
    start + ' PRIVATE. 1', start + ' naïve 1', start + ' =SUM 1']) {
    rejects(compare(first + '\n' + line, first), /Ledger row 2/);
  }
});

test('amounts use decimal digits only and reject excess precision, grouping and unsafe cents', () => {
  for (const text of ['$12', '1,234.56', '1 234.56', '1e3', '0x12', '12.345', '--5', 'Infinity',
    'NaN', '.', '+', '90071992547409.92', '-90071992547409.92']) {
    rejects(compare(first, first + '\n' + end + ' PRIVATE ' + text), /Deposits row 2/);
  }
  const amount = start + ' A 90071992547409.91';
  assert.equal(compare(amount, amount).matchedCents, Number.MAX_SAFE_INTEGER);
});

test('both list totals and the independently matched subset stay within safe integer cents', () => {
  for (const sign of ['+', '-']) {
    const over = start + ' A ' + sign + '90071992547409.91\n' + end + ' B ' + sign + '.01';
    rejects(compare(over, first), /Ledger row 2.*safe range/);
    rejects(compare(first, over), /Deposits row 2.*safe range/);
    const offset = sign === '-' ? '1' : '-1';
    rejects(compare(start + ' U ' + offset + '\n' + over, start + ' V ' + offset + '\n' + over), /Ledger row 3.*matched total/);
  }
});
