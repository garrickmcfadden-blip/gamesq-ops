'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseMoneyAmount } = require('../lib/create-verified');

// Load the real create methods with an in-memory query builder. Never load
// environment credentials, the Supabase client or a network transport.
const modulePath = require.resolve('../lib/supabase');
const dbPath = require.resolve('../lib/db');
const previous = require.cache[modulePath];
const previousDb = require.cache[dbPath];
const fake = {};
require.cache[modulePath] = { loaded: true, exports: { supabase: fake } };
delete require.cache[dbPath];
const { createContactRecord, createWaitingItemRecord, createMoneyItemRecord } = require('../lib/db');
if (previous) require.cache[modulePath] = previous;
else delete require.cache[modulePath];
if (previousDb) require.cache[dbPath] = previousDb;
else delete require.cache[dbPath];

function intercept(reply) {
  const calls = [];
  fake.from = table => {
    const call = { table, method: 'GET', filters: {} };
    return {
      insert(row) { call.method = 'POST'; call.row = { ...row }; return this; },
      select(fields) { call.fields = fields.split(',').map(s => s.trim()); return this; },
      eq(column, value) { call.filters[column] = value; return this; },
      then(resolve, reject) {
        calls.push(call);
        return Promise.resolve().then(() => reply(call, calls.length)).then(resolve, reject);
      },
    };
  };
  return calls;
}

const uuid = n => 'b73c3200-bbef-4567-a800-' + String(n).padStart(12, '0');
const id = uuid(71);
const matterId = uuid(4);
const draft = { id, matterId };
const key = { id, matter_id: matterId };
const examples = [
  {
    table: 'contacts', save: createContactRecord,
    input: { ...draft, name: '  Marina Example ', role: 'other', phone: '555-0101', email: 'x@example.invalid' },
    row: { ...key, name: '  Marina Example ', role: 'other', phone: '555-0101', email: 'x@example.invalid' },
  },
  {
    table: 'waiting_items', save: createWaitingItemRecord,
    input: { ...draft, subject: 'Sample invoice', waitingOn: 'Example office', age: '5 days', next: 'Check Friday' },
    row: { ...key, subject: 'Sample invoice', waiting_on: 'Example office', age_label: '5 days', next_step: 'Check Friday' },
  },
  {
    table: 'money_items', save: createMoneyItemRecord,
    input: { ...draft, status: 'Sample payment', amount: '$1,045.29', next: 'Confirm' },
    row: { ...key, status: 'Sample payment', amount: 1045.29, next_step: 'Confirm' },
  },
];

for (const { table, save, input, row } of examples) {
  test(table + ' returns only the verified row ID and selects the complete intended fields', async () => {
    const calls = intercept(({ row }) => ({ data: [{ ...row, created_at: '2027-05-07' }] }));
    assert.equal(await save(input), id);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].table, table);
    assert.equal(calls[0].method, 'POST');
    assert.deepEqual(calls[0].row, row);
    assert.deepEqual(calls[0].fields.sort(), Object.keys(row).sort());
  });

  test(table + ' checks ambiguous receipts once against the original ID and file', async () => {
    for (const result of [null, { data: [] }, { data: [{ ...row, id: uuid(90) }] }, { error: 'Interrupted' }]) {
      const calls = intercept(({ method }) => {
        if (method === 'GET') return { data: [row] };
        if (!result) throw Error('Lost response');
        return result;
      });
      const changed = { ...input };
      const attempt = save(changed);
      changed.id = uuid(91);
      changed.matterId = uuid(92);
      assert.equal(await attempt, id);
      assert.deepEqual(calls.map(c => c.method), ['POST', 'GET']);
      assert.equal(calls[1].table, table);
      assert.deepEqual(calls[1].filters, key);
      assert.deepEqual(calls[1].fields.sort(), Object.keys(row).sort());
    }
  });

  test(table + ' keeps one entry after lost commit and failed read followed by a same-ID retry', async () => {
    const saved = [];
    const calls = intercept(({ method, row }, number) => {
      if (method === 'POST') {
        if (saved.some(item => item.id === row.id)) return { error: { code: '23505' } };
        saved.push(row);
        throw Error('Response lost');
      }
      if (number === 2) throw Error('Private backend message');
      return { data: saved };
    });
    await assert.rejects(save(input), { message: 'The saved entry could not be verified.' });
    assert.deepEqual(calls.map(c => c.method), ['POST', 'GET']);
    assert.equal(await save(input), id);
    assert.deepEqual(calls.map(c => c.method), ['POST', 'GET', 'POST', 'GET']);
    assert.deepEqual(calls[0].row, calls[2].row);
    assert.deepEqual(saved, [row]);
  });

  test(table + ' refuses rejected writes, non-unique rows and any mismatched or omitted field', async () => {
    const responses = [
      { data: [] }, { data: [row, row] }, { data: [row], error: { code: '42501' } },
      { data: [null] }, { data: null }, { data: [ { ...row, matter_id: uuid(5) } ] },
    ];
    for (const field of Object.keys(row)) {
      const missing = { ...row };
      delete missing[field];
      responses.push({ data: [missing] }, { data: [{ ...row, [field]: field === 'amount' ? 1045.28 : 'different' }] });
    }
    for (const response of responses) {
      const calls = intercept(() => response);
      await assert.rejects(save(input), /could not be verified/);
      assert.deepEqual(calls.map(c => c.method), ['POST', 'GET']);
    }
  });

  test(table + ' cannot overwrite another file or duplicate an entry on concurrent same-key submits', async () => {
    const rows = [];
    const calls = intercept(({ method, row, filters }) => {
      if (method === 'GET') return { data: rows.filter(r => r.id === filters.id && r.matter_id === filters.matter_id) };
      if (rows.some(r => r.id === row.id)) return { error: { code: '23505' } };
      rows.push(row);
      return { data: [row] };
    });
    assert.deepEqual(await Promise.all([save(input), save(input)]), [id, id]);
    await assert.rejects(save({ ...input, matterId: uuid(81) }), /could not be verified/);
    assert.deepEqual(calls.at(-1).filters, { id, matter_id: uuid(81) });
    assert.deepEqual(rows, [row]);
  });
}

test('checks IDs, required text, role and exact numeric(12,2) limits before any write', async () => {
  const calls = intercept(() => { throw Error('Unexpected request'); });
  for (const { save, input } of examples) {
    for (const patch of [{ id: undefined }, { id: 'invalid' }, { id: [id] }, { matterId: 'wrong' }, { matterId: '' }]) {
      await assert.rejects(save({ ...input, ...patch }));
    }
  }
  await assert.rejects(createContactRecord({ ...draft, name: ' ', role: 'witness' }));
  await assert.rejects(createContactRecord({ ...draft, name: 'Example', role: 'unknown' }));
  await assert.rejects(createWaitingItemRecord({ ...draft, subject: ' ', waitingOn: 'Desk' }));
  await assert.rejects(createMoneyItemRecord({ ...draft, status: '  ', amount: '0' }));
  for (const amount of ['$', ',', '$-','12,34', '4$5', '1e4', 'NaN', 'Infinity', '0x10', '3.141',
    '10000000000', '-10,000,000,000.00', '1 2', '1.2.3', {}, false]) {
    assert.equal(parseMoneyAmount(amount), undefined);
    await assert.rejects(createMoneyItemRecord({ ...draft, status: 'Payment', amount }));
  }
  assert.equal(calls.length, 0);
});

test('keeps absent optional text as SQL NULL and verifies null columns explicitly', async () => {
  for (const [save, input, fields] of [
    [createContactRecord, { ...draft, name: 'Avery Example', role: 'client', phone: '' }, ['phone', 'email']],
    [createWaitingItemRecord, { ...draft, subject: 'Invoice', waitingOn: '', next: '' }, ['age_label', 'next_step']],
    [createMoneyItemRecord, { ...draft, status: 'Pending' }, ['amount', 'next_step']],
  ]) {
    const calls = intercept(({ row }) => ({ data: [row] }));
    assert.equal(await save(input), id);
    for (const field of fields) {
      assert.equal(calls[0].row[field], null);
      const missing = { ...calls[0].row };
      delete missing[field];
      intercept(() => ({ data: [missing] }));
      await assert.rejects(save(input), /could not be verified/);
    }
  }
});

test('blank, zero, signed amounts and fractional dollars round-trip without cent rounding or coercion', async () => {
  for (const [amount, expected] of [
    [undefined, null], ['', null], ['  ', null], ['0', 0], ['  $0.00  ', 0], ['-0.00', 0],
    ['.09', 0.09], ['$1,200', 1200], ['-$19.05', -19.05], ['$-2.8', -2.8], ['$9,999,999,999.99', 9999999999.99],
  ]) {
    assert.equal(parseMoneyAmount(amount), expected);
    const calls = intercept(({ row }) => ({ data: [{ ...row, amount: expected === null ? null : expected.toFixed(2) }] }));
    const input = { ...draft, amount, status: 'Payment' };
    assert.equal(await createMoneyItemRecord(input), id);
    assert.equal(calls[0].row.amount, expected);
    for (const wrong of [expected === null ? 0 : null, false, '', '$0', '0.000']) {
      intercept(() => ({ data: [{ ...calls[0].row, amount: wrong }] }));
      await assert.rejects(createMoneyItemRecord(input), /could not be verified/);
    }
  }
});
