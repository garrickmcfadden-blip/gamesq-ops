'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

// The local test loader transpiles db.ts. Substitute a query builder before
// importing it so the real client, credentials and transport are never used.
const apiPath = require.resolve('../lib/supabase');
const dbPath = require.resolve('../lib/db');
const oldApi = require.cache[apiPath];
const oldDb = require.cache[dbPath];
const client = {};
require.cache[apiPath] = { loaded: true, exports: { supabase: client } };
delete require.cache[dbPath];
const { createMatterRecord: save } = require('../lib/db');
if (oldApi) require.cache[apiPath] = oldApi;
else delete require.cache[apiPath];
if (oldDb) require.cache[dbPath] = oldDb;
else delete require.cache[dbPath];

function intercept(reply) {
  const calls = [];
  client.from = table => {
    const call = { table, method: 'GET', filters: [] };
    return {
      insert(body) { call.method = 'POST'; call.body = { ...body }; return this; },
      select(fields) { call.fields = fields.split(',').map(field => field.trim()).sort(); return this; },
      eq(column, value) { call.filters.push([column, value]); return this; },
      then(resolve, reject) {
        calls.push(call);
        return Promise.resolve().then(() => reply(call, calls.length)).then(resolve, reject);
      },
    };
  };
  return calls;
}

const id = 'a7300162-5e44-41f0-b221-000000000001';
const other = 'a7300162-5e44-41f0-b221-000000000002';
const draft = {
  id, title: '  Synthetic intake  ', client: 'Avery Example', stage: 'Intake', priority: 'medium',
  owner: 'Example desk', status: 'Pending', nextAction: 'Call back', blocker: 'Awaiting form',
  projectedValue: '$1,290.50', incidentDate: '2028-02-29', statute: '2030-02-28',
  claimNumber: 'EXAMPLE-001', adjusterName: 'Casey Example', adjusterPhone: '555-0100',
};
const entry = {
  id, title: draft.title, client_name: draft.client, stage: 'Intake', priority: 'medium',
  owner: draft.owner, status: draft.status, next_action: draft.nextAction, blocker: draft.blocker,
  projected_value: 1290.5, incident_date: draft.incidentDate, statute_date: draft.statute,
  claim_number: draft.claimNumber, adjuster_name: draft.adjusterName, adjuster_phone: draft.adjusterPhone,
  last_activity: 'Matter created in Mission Control', source_type: null, source_detail: null, campaign: null,
};
const row = { ...entry, projected_value: '1290.50', archived: false, created_at: '2028-03-01T17:42:00Z' };
const fields = Object.keys(row).sort();
const post = { table: 'matters', method: 'POST', body: entry, fields, filters: [] };
const read = { table: 'matters', method: 'GET', fields, filters: [['id', id]] };
const unverified = { message: 'The saved matter could not be verified.' };

test('intake inserts only the draft fields and returns the verified server row', async () => {
  const calls = intercept(() => ({ data: [row], error: null }));
  assert.deepEqual(await save({ ...draft, archived: true, created_at: 'ignored', campaign: 'ignored' }), row);
  assert.deepEqual(calls, [post]);
});

test('empty strings, optional nulls, zero and negative projections round-trip distinctly', async () => {
  for (const [projectedValue, amount] of [[undefined, null], ['', null], ['  ', null], ['$0.00', 0], ['-.07', -0.07]]) {
    const input = {
      id, title: draft.title, client: draft.client, stage: draft.stage, priority: draft.priority,
      owner: '', status: '', nextAction: '', blocker: '', incidentDate: '', claimNumber: '', projectedValue,
    };
    const empty = {
      ...entry, owner: '', status: '', next_action: '', projected_value: amount,
      incident_date: null, statute_date: null, blocker: null, claim_number: null,
      adjuster_name: null, adjuster_phone: null,
    };
    const receipt = { ...empty, archived: false };
    const calls = intercept(() => ({ data: [receipt] }));
    assert.deepEqual(await save(input), receipt);
    assert.deepEqual(calls, [{ ...post, body: empty }]);
    for (const key of Object.keys(empty).filter(key => empty[key] === null)) {
      const missing = { ...receipt };
      delete missing[key];
      intercept(() => ({ data: [missing] }));
      await assert.rejects(save(input), unverified);
    }
    intercept(() => ({ data: [{ ...receipt, projected_value: amount === null ? 0 : null }] }));
    await assert.rejects(save(input), unverified);
  }
});

test('an ambiguous insert triggers one ID-only read against the original draft snapshot', async () => {
  for (const response of [null, { data: [] }, { data: [{ ...row, id: other }] }, { data: [row], error: { code: '23505' } }]) {
    const calls = intercept(({ method }) => {
      if (method === 'GET') return { data: [row] };
      if (!response) throw Error('Interrupted');
      return response;
    });
    const input = { ...draft };
    const attempt = save(input);
    input.id = other;
    input.client = 'Edited after submission';
    assert.deepEqual(await attempt, row);
    assert.deepEqual(calls, [post, read]);
  }
});

test('lost insert response and unavailable read followed by a same-ID retry save exactly one matter', async () => {
  const saved = [];
  const calls = intercept(({ method, body }, count) => {
    if (method === 'POST') {
      if (saved.some(item => item.id === body.id)) return { error: { code: '23505' } };
      saved.push({ ...body, archived: false, created_at: row.created_at });
      throw Error('Interrupted after commit');
    }
    if (count === 2) throw Error('Private backend details');
    return { data: saved };
  });
  await assert.rejects(save(draft), unverified);
  assert.deepEqual(calls, [post, read]);
  assert.deepEqual(await save(draft), saved[0]);
  assert.deepEqual(calls, [post, read, post, read]);
  assert.deepEqual(saved, [{ ...entry, archived: false, created_at: row.created_at }]);
  await assert.rejects(save({ ...draft, title: 'A different file' }), unverified);
  assert.deepEqual(saved, [{ ...entry, archived: false, created_at: row.created_at }]);
});

test('concurrent same-ID submits converge on one row even when the title and client already exist', async () => {
  const saved = [{ ...row, id: other }];
  const calls = intercept(({ method, body, filters }) => {
    if (method === 'GET') return { data: saved.filter(item => item.id === filters[0][1]) };
    if (saved.some(item => item.id === body.id)) return { error: { code: '23505' } };
    saved.push(row);
    return { data: [row] };
  });
  assert.deepEqual(await Promise.all([save(draft), save(draft)]), [row, row]);
  assert.deepEqual(calls, [post, post, read]);
  assert.deepEqual(saved, [{ ...row, id: other }, row]);
});

test('both paths refuse ambiguous, incomplete, archived or conflicting rows even with a matching title', async () => {
  const responses = [
    { data: [row], error: { message: 'Private backend details' } }, { data: null }, { data: [null] },
    { data: row }, { data: [] }, { data: [row, row] }, { data: [{ ...row, id: other }] },
    { data: [{ ...row, created_at: 42 }] },
    ...[true, null, 'false'].map(archived => ({ data: [{ ...row, archived }] })),
    ...[1290.51, '1290.500', '$1,290.50', null].map(projected_value => ({ data: [{ ...row, projected_value }] })),
  ];
  for (const key of [...Object.keys(entry), 'archived']) {
    const missing = { ...row };
    delete missing[key];
    responses.push({ data: [missing] }, { data: [{ ...row, [key]: 'changed' }] });
  }
  for (const response of responses) {
    const calls = intercept(() => response);
    await assert.rejects(save(draft), unverified);
    assert.deepEqual(calls, [post, read]);
  }
});

test('invalid identity, required fields, dates and amounts are rejected before querying', async () => {
  const calls = intercept(() => { throw Error('Unexpected request'); });
  for (const patch of [
    { id: undefined }, { id: '' }, { id: 'invalid' }, { id: [id] }, { title: ' ' }, { client: '' },
    { stage: 'unknown' }, { priority: 'unknown' }, { owner: null }, { nextAction: undefined }, { claimNumber: false },
    { incidentDate: '2027-02-29' }, { statute: '2030-03-01T00:00:00Z' },
    { projectedValue: '3.141' }, { projectedValue: '10,000,000,000.00' }, { projectedValue: '1,23' },
  ]) await assert.rejects(save({ ...draft, ...patch }));
  assert.deepEqual(calls, []);
});
