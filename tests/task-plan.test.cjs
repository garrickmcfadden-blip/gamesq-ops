'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { previewTaskPlan, taskPlanNeeds, taskPlanPatch, StaleTask, TaskSaves } = require('../lib/task-saves');
const api = require.resolve('../lib/supabase');
const client = {};
require.cache[api] = { loaded: true, exports: { supabase: client } };
const { updateTaskPlanRecord } = require('../lib/db');

const id = 'b73c3200-bbef-4567-a800-000000000143';
const file = 'b73c3200-bbef-4567-a800-000000000042';
const other = 'b73c3200-bbef-4567-a800-000000000077';
const task = Object.freeze({
  id, matterId:file, title:'Fictional task', status:'in_progress', owner:'Office',
  due:'No due date', priority:'high',
});
const saved = { ...task, owner:'Doug', due:'2027-03-12T16:30:00.000Z' };
const recorded = '2027-04-30T20:43:15.123456-07:00';

test('only missing fields can change and an explicit named owner is required', () => {
  assert.deepEqual(taskPlanNeeds(task), {owner:true, due:true});
  assert.deepEqual(taskPlanPatch(task, saved), {owner:'Doug', due_at:saved.due});
  const dated = {...task, due:recorded};
  assert.deepEqual(taskPlanPatch(dated, previewTaskPlan(dated, 'Garrick', '', '')), {owner:'Garrick'});
  for (const owner of ['Garrick', ' doug ', 'GARRICK', 'Doug']) {
    const assigned = {...task, owner};
    assert.deepEqual(taskPlanPatch(assigned, {...saved, owner}), {due_at:saved.due});
    assert.throws(() => taskPlanPatch(assigned, {...saved, owner:owner === 'Doug' ? 'Garrick' : 'Doug'}));
  }
  for (const changes of [
    {status:'done'}, {priority:'low'}, {title:'Replacement'}, {id:other}, {matterId:other},
    {owner:''}, {owner:'Team'}, {owner:'Garrick & Doug'}, {due:'No due date'}, {due:'2027-03-12T09:30:00'},
  ]) assert.throws(() => taskPlanPatch(task, {...saved, ...changes}));
  assert.throws(() => taskPlanPatch({...task, status:'done'}, {...saved, status:'done'}));
  assert.throws(() => taskPlanPatch(saved, saved));
  assert.throws(() => taskPlanPatch(dated, saved));
  assert.throws(() => taskPlanPatch({...task, due:'malformed'}, saved));
  assert.throws(() => taskPlanPatch(dated, {...saved, due:recorded.replace('456', '457')}));
});

test('preview preserves local wall time and refuses missing, impossible or repeated times', () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = 'America/Phoenix';
    assert.deepEqual(previewTaskPlan(task, 'Doug', '2027-03-12', '09:30'), saved);
    for (const [owner, day, time] of [
      ['', '2027-03-12', '09:30'], ['Doug', '', '09:00'], ['Doug', '2027-03-12', ''],
      ['Doug', '2027-02-29', '09:00'], ['Doug', '2027-03-12', '24:00'],
    ]) assert.throws(() => previewTaskPlan(task, owner, day, time));
    process.env.TZ = 'America/New_York';
    assert.throws(() => previewTaskPlan(task, 'Doug', '2027-03-14', '02:30'));
    assert.throws(() => previewTaskPlan(task, 'Doug', '2027-11-07', '01:30'));
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

const row = ({ id, matterId, title, status, priority, owner, due }) =>
  ({ id, matter_id:matterId, title, status, priority, owner, due_at:due === 'No due date' ? null : due });

function mock({ prior=row(task), receipt=[row(saved)], readback=row(saved), matter={} } = {}) {
  const calls = [];
  let reads = 0;
  client.from = table => {
    const call = {table, filters:{}};
    return {
      select(fields) { call.fields = fields; return this; },
      update(body) { call.body = body; return this; },
      eq(name, value) { call.filters[name] = ['eq', value]; return this; },
      is(name, value) { call.filters[name] = ['is', value]; return this; },
      then(resolve) {
        calls.push(call);
        const data = table === 'matters' ? [{ id:file, archived:false, status:'Active', ...matter }]
          : call.body ? receipt : [reads++ ? readback : prior];
        resolve({data, error:null});
      },
    };
  };
  return calls;
}

test('guard every writable field, keep the task title out of URLs and verify the returned record twice', async () => {
  for (const owner of ['Office', '', null]) {
    const calls = mock({prior:{...row(task), owner}});
    assert.deepEqual(await updateTaskPlanRecord({...task, owner:owner ?? ''}, saved, async () => {
      assert.equal(calls.length, 2);
      assert(!calls.some(call => call.body));
    }), saved);
    assert.equal(calls.length, 4);
    assert.deepEqual(calls.find(call => call.table === 'matters').filters, {id:['eq',file]});
    const patch = calls.find(call => call.body);
    assert.deepEqual(patch.body, {owner:'Doug', due_at:saved.due});
    assert.deepEqual(patch.filters, {
      id:['eq',id], matter_id:['eq',file], owner:[owner === null ? 'is' : 'eq',owner],
      priority:['eq',task.priority], status:['eq',task.status], due_at:['is',null],
    });
    assert.deepEqual(calls.at(-1).filters, {id:['eq',id]});
  }
});

test('closed, missing or changed files and stale tasks stop before any write', async () => {
  for (const issue of [
    {matter:{archived:true}}, {matter:{id:other}}, {matter:{status:'File closed'}}, {matter:{status:undefined}},
    ...[{title:'Edited'}, {matter_id:other}, {priority:'low'}, {owner:'Garrick'}, {due_at:recorded}, {status:'done'}]
      .map(changes => ({prior:{...row(task), ...changes}})),
  ]) {
    const calls = mock(issue);
    let began = false;
    await assert.rejects(updateTaskPlanRecord(task, saved, async () => { began = true; }));
    assert.equal(began, false);
    assert.equal(calls.some(call => call.body), false);
  }
  mock({receipt:[], readback:{...row(task), due_at:recorded}});
  await assert.rejects(updateTaskPlanRecord(task, saved, async () => {}), StaleTask);
});

test('no unverified receipt, duplicate or divergent readback can report success or replay a write', async () => {
  const wrong = {...row(saved), title:'Changed'};
  for (const issue of [
    {receipt:null}, {receipt:[row(saved),row(saved)]}, {receipt:[wrong]}, {readback:wrong},
    {readback:{...row(saved), due_at:'2027-03-12T16:30:00.000001Z'}},
  ]) {
    const calls = mock(issue);
    await assert.rejects(updateTaskPlanRecord(task, saved, async () => {}));
    assert.equal(calls.filter(call => call.body).length, 1);
  }
});

function controller() {
  const memory = new Map();
  const state = { identity:'first', verified:[], writes:0, actual:saved, roles:[] };
  const storage = {
    getItem:key => memory.get(key) ?? null,
    setItem:(key, value) => memory.set(key, value),
    removeItem:key => memory.delete(key),
  };
  function start() {
    return new TaskSaves({
      identity:async restricted => { state.roles.push(restricted); return state.identity; },
      storage:() => storage,
      onView:view => { state.view = view; },
      onTask:value => state.verified.push(value),
      onStatus:status => { state.notice = status; },
      read:async () => state.actual,
      create:async input=>{
        state.writes++;
        state.sent=input;
        return state.alter ? state.alter(input) : {...input};
      },
      plan:async (_before, _after, begin) => {
        if (state.preflight) await state.preflight();
        await begin();
        state.writes++;
        throw new Error('Lost receipt');
      },
    });
  }
  return {state, memory, start, storage};
}

test('recovery survives reload with only the intended row hash and never replays the update', async () => {
  const {state, memory, start} = controller();
  const first = start();
  await first.initialize();
  assert.equal(await first.plan(task, saved), false);
  assert.equal(state.view.updates[id], 'unverified');
  assert.equal(state.writes, 1);
  assert.equal(await first.plan(task, saved), false);
  assert.equal(state.writes, 1);
  assert.deepEqual(state.verified, []);
  assert(state.roles.slice(1).every(Boolean));
  assert.doesNotMatch(memory.get('first'), /Fictional|Doug|2027|Office/);
  first.stop();
  const next = start();
  await next.initialize();
  state.actual = {...saved, status:'done'};
  assert.equal(await next.recover(id), false);
  assert(next.blocked(id));
  state.actual = saved;
  assert.equal(await next.recover(id), true);
  assert.equal(next.blocked(id), false);
  assert.deepEqual(state.verified, [saved]);
  assert.equal(memory.size, 0);
  assert.equal(state.writes, 1);
});

test('preflight, lost identity and failed journal storage cannot submit a plan', async () => {
  for (const action of ['closed', 'switched', 'stopped', 'storage', 'stale']) {
    const {state, memory, start, storage} = controller();
    const saves = start();
    await saves.initialize();
    state.preflight = async () => {
      if (action === 'switched') state.identity = 'different';
      if (action === 'stopped') saves.stop();
      if (action === 'storage') storage.setItem = () => {};
      if (action === 'closed') throw new Error('Closed');
      if (action === 'stale') throw new StaleTask({...task, owner:'Garrick'});
    };
    assert.equal(await saves.plan(task, saved), false);
    assert.equal(state.writes, 0);
    assert.equal(memory.size, 0);
    assert.deepEqual(state.verified, action === 'stale' ? [{...task, owner:'Garrick'}] : []);
    if (action === 'closed' || action === 'stale') assert.equal(saves.blocked(id), false);
  }
});

test('a new task link can only use the verified ID even when every other field repeats',async()=>{
  const {state,start,memory}=controller();
  const saves=start();
  await saves.initialize();
  const input={matterId:file,title:'Confirm time',owner:'Doug',priority:'medium',due:'No due date',status:'open'};
  const first=await saves.create(input,'queue');
  assert.deepEqual(first,state.sent);
  const second=await saves.create(input,'queue');
  assert.notEqual(first.id,second.id);
  assert.deepEqual(second,{...first,id:state.sent.id});
  assert.deepEqual(state.verified,[first,second]);
  assert.equal(memory.size,0);
  state.alter=()=>first;
  assert.equal(await saves.create(input,'queue'),false);
  assert.equal(state.writes,3);
  assert.deepEqual(state.verified,[first,second]);
  assert(saves.blocked());
  assert.equal(state.view.creation,'unverified');
  assert.equal(await saves.create(input,'queue'),false);
  assert.equal(state.writes,3);
  assert.doesNotMatch(memory.get('first'),/Confirm time|Doug/);
});
