'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RowWrites } = require('../lib/row-writes');

// Substitute a local query builder before importing db.ts. These tests
// exercise the production filters and payloads with no environment or API.
const apiPath = require.resolve('../lib/supabase');
const dbPath = require.resolve('../lib/db');
const oldApi = require.cache[apiPath];
const oldDb = require.cache[dbPath];
const client = {};
require.cache[apiPath] = { loaded: true, exports: { supabase: client } };
delete require.cache[dbPath];
const db = require('../lib/db');
if (oldApi) require.cache[apiPath] = oldApi;
else delete require.cache[apiPath];
if (oldDb) require.cache[dbPath] = oldDb;
else delete require.cache[dbPath];

function stub(reply) {
  const calls = [];
  client.from = table => {
    const call = { table, filters: [] };
    return {
      update(body) { Object.assign(call, { method: 'PATCH', body }); return this; },
      insert(body) { Object.assign(call, { method: 'POST', body }); return this; },
      upsert(body, options) { Object.assign(call, { method: 'UPSERT', body, options }); return this; },
      delete() { call.method = 'DELETE'; return this; },
      eq(column, value) { call.filters.push([column, 'eq', value]); return this; },
      is(column, value) { call.filters.push([column, 'is', value]); return this; },
      select(fields) { call.fields = fields?.split(',').map(field => field.trim()); return this; },
      single() { call.single = true; return this; },
      then(resolve, reject) {
        calls.push(call);
        return Promise.resolve().then(() => reply(call, calls.length)).then(resolve, reject);
      },
    };
  };
  return calls;
}

const id = 'b73c3200-bbef-4567-a800-000000000173';
const file = 'b73c3200-bbef-4567-a800-000000000004';
const other = 'b73c3200-bbef-4567-a800-000000000005';
const timestamp = '2027-05-12T09:00:00.123456-07:00';
const utc = '2027-05-12T16:00:00.123456+00:00';
const scoped = { id, matter_id: file };
const filters = [['id', 'eq', id], ['matter_id', 'eq', file]];
const unassigned = [['id', 'eq', id], ['matter_id', 'is', null]];
const waiting = { subject: 'Sample', waitingOn: 'Example desk', age: '', next: 'Check Friday' };
const event = { title: 'Synthetic hearing', kind: 'Event', startsAt: timestamp };
const money = { status: 'Sample payment', amount: '$1,250.50', next: '' };
const cases = [
  {
    table: 'matters', method: 'PATCH', filters: [['id', 'eq', file]], identity: { id: file },
    write: () => db.updateMatterRecord(file, {
      nextAction: ' Call tomorrow ', blocker: '', status: 'Active', stage: 'Treatment',
      priority: 'high', owner: 'Doug', incidentDate: '2027-04-15', statute: '', claimNumber: 'EXAMPLE-07',
      value: '0', archived: true, archivedAt: timestamp,
    }),
    body: {
      next_action: ' Call tomorrow ', blocker: null, status: 'Active', stage: 'Treatment', priority: 'high',
      owner: 'Doug', incident_date: '2027-04-15', statute_date: null, claim_number: 'EXAMPLE-07',
      projected_value: 0, archived: true, archived_at: timestamp,
    },
    normalized: { projected_value: '0.00', archived_at: utc },
  },
  {
    table: 'matter_milestones', method: 'UPSERT', filters: [], identity: { matter_id: file },
    write: () => db.upsertMatterMilestoneRecord(file, {
      leadCreatedAt: '2027-05-01', medicalRecordsComplete: true, medicalRecordsCompleteAt: timestamp,
      medicalBillsComplete: false, medicalBillsCompleteAt: '', trialDate: '2027-09-01',
    }),
    body: {
      matter_id: file, lead_created_at: '2027-05-01', medical_records_complete: true,
      medical_records_complete_at: timestamp, medical_bills_complete: false, medical_bills_complete_at: null,
      trial_date: '2027-09-01',
    },
    normalized: { lead_created_at: '2027-05-01T00:00:00Z', medical_records_complete_at: utc, trial_date: '2027-09-01 00:00:00+00' },
  },
  {
    table: 'money_items', method: 'PATCH', filters, identity: scoped,
    write: () => db.updateMoneyItemRecord(id, money, file),
    body: { status: money.status, amount: 1250.5, next_step: null }, normalized: { amount: '1250.50' },
  },
  {
    table: 'events', method: 'PATCH', filters, identity: scoped,
    write: () => db.updateEventRecord(id, event, file),
    body: { title: event.title, kind: event.kind, starts_at: timestamp }, normalized: { starts_at: utc },
  },
  {
    table: 'events', method: 'PATCH', filters: unassigned, identity: { id, matter_id: null },
    write: () => db.updateEventRecord(id, { ...event, startsAt: '' }, undefined),
    body: { title: event.title, kind: event.kind, starts_at: null },
  },
  ...[
    ['events', db.deleteEventRecord], ['matter_notes', db.deleteMatterNoteRecord],
    ['waiting_items', db.deleteWaitingItemRecord], ['money_items', db.deleteMoneyItemRecord],
  ].map(([table, remove]) => ({
    table, method: 'DELETE', filters, identity: scoped, write: () => remove(id, file),
  })),
  {
    table: 'events', method: 'DELETE', filters: unassigned, identity: { id, matter_id: null },
    write: () => db.deleteEventRecord(id, undefined),
  },
];

for (const spec of cases) {
  const label = spec.method + ' ' + spec.table + (spec.filters === unassigned ? ' (unassigned)' : '');
  test(label + ' scopes the change and checks one complete receipt', async () => {
    const expected = { ...spec.identity, ...spec.body, ...spec.normalized };
    const calls = stub(() => ({ data: [expected], error: null }));
    await spec.write();
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.equal(call.table, spec.table);
    assert.equal(call.method, spec.method);
    assert.deepEqual(call.body, spec.body);
    assert.deepEqual(call.filters, spec.filters);
    assert.deepEqual(call.fields.sort(), Object.keys(expected).sort());
    if (spec.method === 'UPSERT') assert.deepEqual(call.options, { onConflict: 'matter_id' });

    const badReplies = [
      { data: [] }, { data: [expected, expected] }, { data: [null] }, { data: null },
      { data: [expected], error: { message: 'Rejected by test server' } },
    ];
    for (const field of Object.keys(expected)) {
      const missing = { ...expected };
      delete missing[field];
      const value = expected[field];
      const wrong = field === 'id' || field === 'matter_id' ? other :
        typeof value === 'boolean' ? !value : value === null ? '' : 'different';
      badReplies.push({ data: [missing] }, { data: [{ ...expected, [field]: wrong }] });
    }
    for (const response of badReplies) {
      const rejected = stub(() => response);
      await assert.rejects(spec.write(), /could not be verified/);
      assert.equal(rejected.length, 1, 'No automatic retry after an uncertain write');
    }
  });
}

const originalWaiting = { id, matterId:file, ...waiting, age:'35 days' };
const waitingSnapshot = { ...scoped, subject: waiting.subject, waiting_on: waiting.waitingOn,
  age_label: originalWaiting.age, next_step: waiting.next, updated_at:timestamp };
const revisedWaiting = { ...waiting, age:'Requested · 2027-05-07\n35 days' };
const waitingChange = { subject: waiting.subject, waiting_on: waiting.waitingOn, age_label: revisedWaiting.age, next_step: waiting.next };
const saveWaiting = () => db.updateWaitingItemRecord(originalWaiting, revisedWaiting);

test('waiting edits preflight the original row, hold the version and verify receipt and readback', async () => {
  let saved;
  const calls = stub(call => {
    if(call.method==='PATCH') saved = { ...scoped, ...call.body };
    return { data:[saved || waitingSnapshot] };
  });
  await saveWaiting();
  assert.deepEqual(calls.map(c=>c.method||'GET'),['GET','PATCH','GET']);
  assert.deepEqual(calls[0].filters,filters);
  assert.deepEqual(calls[2].filters,filters);
  const patch = calls[1];
  assert.deepEqual(patch.filters,[...filters,['updated_at','eq',timestamp]]);
  assert.deepEqual(patch.body,{ ...waitingChange, updated_at:saved.updated_at });
  assert(Date.parse(saved.updated_at)>Date.parse(timestamp));
  for (const call of calls) {
    assert.equal(call.table,'waiting_items');
    assert.deepEqual(call.fields.sort(),Object.keys(saved).sort());
  }
  for(const step of [2,3]) {
    const badReplies = [
      { data:[] },{data:[null]},{data:null},{data:[saved,saved]},{data:[saved],error:{message:'Rejected'}},
    ];
    for(const field of Object.keys(saved)) {
      const missing={ ...saved };
      delete missing[field];
      badReplies.push({data:[missing]},{data:[{...saved,[field]:field==='id'||field==='matter_id'?other:'incorrect'}]});
    }
    for(const response of badReplies) {
      let row=waitingSnapshot;
      const failures=stub((call,number)=>{
        if(call.method==='PATCH') row={ ...scoped, ...call.body };
        if(number===step && response.data?.length===1 && response.data[0]?.updated_at===saved.updated_at) {
          response.data[0].updated_at=row.updated_at;
        }
        return number===step ? response : {data:[row]};
      });
      await assert.rejects(saveWaiting(),/could not be verified/);
      assert.equal(failures.length,step,'No automatic replay of an uncertain write');
    }
  }
});

test('a changed or missing waiting item or malformed version stops before PATCH', async () => {
  for(const patch of [{id:other},{matter_id:other},{subject:'Different'},{waiting_on:'Different'},
    {age_label:'36 days'},{next_step:'Revised'},{age_label:undefined},{next_step:7},
    {updated_at:'invalid'},{updated_at:'2027-02-29T01:00:00Z'}]) {
    const calls=stub(()=>({data:[{...waitingSnapshot,...patch}]}));
    await assert.rejects(saveWaiting());
    assert.equal(calls.length,1);
    assert.equal(calls[0].method,undefined);
  }
  for(const reply of [{data:[]},{data:[waitingSnapshot,waitingSnapshot]},{data:null},{data:[waitingSnapshot],error:{}}]) {
    const calls=stub(()=>reply);
    await assert.rejects(saveWaiting());
    assert.equal(calls.length,1);
  }
});

test('a waiting edit with a lost receipt confirms the exact row on retry without replay', async () => {
  let current=waitingSnapshot;
  const calls=stub(call=>{
    if(call.method==='PATCH') {
      current={...scoped,...call.body};
      return {data:[]};
    }
    return {data:[current]};
  });
  await assert.rejects(saveWaiting());
  await saveWaiting();
  assert.deepEqual(calls.map(c=>c.method||'GET'),['GET','PATCH','GET']);
  assert.equal(current.age_label,revisedWaiting.age);
});

test('a waiting item with empty optional values retains nulls and checks the version predicate', async () => {
  let row={...waitingSnapshot,age_label:null,next_step:null,updated_at:null};
  const calls=stub(call=>{
    if(call.method==='PATCH') Object.assign(row,call.body);
    return {data:[row]};
  });
  await db.updateWaitingItemRecord({...originalWaiting,age:'',next:''},{...waiting,subject:'Verify',next:''});
  assert.deepEqual(calls[1].filters,[...filters,['updated_at','is',null]]);
  assert.equal(row.age_label,null);
  assert.equal(row.next_step,null);
});

test('missing or conflicting identities and empty patches stop before writing', async () => {
  const calls = stub(() => ({ data: [] }));
  for (const write of [
    () => db.updateMatterRecord(file, { id: other, blocker: 'Incorrect' }),
    () => db.updateMatterRecord('', { value: '10' }),
    () => db.updateMatterRecord(file, {}),
    () => db.upsertMatterMilestoneRecord(file, { matterId: other, medicalRecordsComplete: true }),
    () => db.upsertMatterMilestoneRecord(file, {}),
    () => db.deleteEventRecord('', file), () => db.deleteEventRecord(id, ''),
    () => db.updateEventRecord(id, event, null), () => db.deleteMatterNoteRecord(id, undefined),
    () => db.deleteMoneyItemRecord(id, undefined), () => db.updateMoneyItemRecord(id, money, undefined),
    () => db.deleteWaitingItemRecord(id, undefined), () => db.updateWaitingItemRecord({ ...waiting, id, matterId: undefined }, waiting),
  ]) await assert.rejects(write());
  assert.equal(calls.length, 0);
});

test('writes distinguish an empty payment or projection from zero and reject invalid amounts before any request', async () => {
  const matter = { id: file, title: 'Example', client: 'Sample', stage: 'Demand', priority: 'low', status: 'Open', owner: 'Doug', nextAction: 'Check' };
  for (const [raw, amount] of [['', null], ['  ', null], ['$0', 0], ['0.00', 0], ['-$1,024.50', -1024.5]]) {
    const calls = stub(c => {
      return { data: [{ ...c.body, ...(c.table === 'matters' ? { id: file, archived: false } : scoped) }] };
    });
    await db.createMatterRecord({ ...matter, projectedValue: raw });
    await db.updateMatterRecord(file, { value: raw });
    await db.updateMoneyItemRecord(id, { ...money, amount: raw }, file);
    assert.equal(calls[0].body.projected_value, amount);
    assert.equal(calls[1].body.projected_value, amount);
    assert.equal(calls[2].body.amount, amount);
    const wrong = amount === null ? 0 : null;
    stub(() => ({ data: [{ id: file, projected_value: wrong }] }));
    await assert.rejects(db.updateMatterRecord(file, { value: raw }));
    stub(() => ({ data: [{ ...scoped, ...calls[2].body, amount: wrong }] }));
    await assert.rejects(db.updateMoneyItemRecord(id, { ...money, amount: raw }, file));
  }
  const calls = stub(() => ({ data: [] }));
  for (const amount of ['$', '1,3', '5.123', '10000000000', '1e4']) {
    await assert.rejects(db.createMatterRecord({ ...matter, projectedValue: amount }), /amount/);
    await assert.rejects(db.updateMatterRecord(file, { value: amount }), /amount/);
    await assert.rejects(db.updateMoneyItemRecord(id, { ...money, amount }, file), /amount/);
  }
  assert.equal(calls.length, 0);
});

test('timestamp receipts must preserve the exact instant including microseconds', async () => {
  for (const starts_at of ['2027-05-12T16:00:00.123455Z', '2027-05-12T09:00:00.123456Z', '2027-02-29T00:00:00Z']) {
    stub(() => ({ data: [{ ...scoped, title: event.title, kind: event.kind, starts_at }] }));
    await assert.rejects(db.updateEventRecord(id, event, file));
  }
  for (const trial_date of ['2027-09-02T00:00:00Z', '2027-09-01T12:00:00Z']) {
    stub(() => ({ data: [{ matter_id: file, trial_date }] }));
    await assert.rejects(db.upsertMatterMilestoneRecord(file, { trialDate: '2027-09-01' }));
  }
});

test('a missed receipt retains combined fields for explicit RowWrites retry and clears a stale archive date', async () => {
  const calls = stub((c, n) => n === 1 ? { data: [] } : { data: [{ id: file, ...c.body }] });
  const queue = new RowWrites(db.updateMatterRecord, () => {});
  const save = queue.save(file, { archived: true, archivedAt: timestamp, owner: 'Doug' });
  queue.save(file, { archived: false, value: '0' });
  assert.equal(await save, false);
  assert.equal(await queue.save(file, { owner: 'Garrick' }), false);
  assert.equal(calls.length, 1);
  assert.equal(await queue.retry(file), true);
  assert.deepEqual(calls[1].body, { archived: false, archived_at: null, owner: 'Garrick', projected_value: 0 });
});
