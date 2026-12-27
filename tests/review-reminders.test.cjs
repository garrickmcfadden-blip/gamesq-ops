'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { createReviewReminders, reviewTime } = require('../lib/review-reminders');
const { SEEDS, makeScenario, toWorkspace } = require('./scenarios/seeds.cjs');

function deferred() {
  let finish;
  const value = new Promise(resolve => { finish = resolve; });
  return { value, finish };
}

// Browser permission, wall time, saved tasks and OS display events are all local fakes.
function setup(seed = 'A', permission = 'granted') {
  const scenario = makeScenario(seed);
  const { input, expected } = scenario.jobs.deadline;
  const tasks = toWorkspace(scenario.db).tasks;
  const original = tasks.find(task => task.id === input.reviewId);
  const moved = { ...original, due: expected.movedReviewAt };
  let now = Date.parse(scenario.now);
  let receipts = [];
  const sent = [];
  const reads = [];
  class Fake {
    static permission = permission;
    static prompts = 0;
    static async requestPermission() { Fake.prompts++; return Fake.permission = 'granted'; }
    constructor(title, options) {
      if (Fake.fail) throw new Error('No system notification support');
      this.title = title;
      this.options = options;
      sent.push(this);
    }
    close() { this.closed = true; }
  }
  const server = { online: true, read: async () => original };
  const session = createReviewReminders({
    api: permission === 'unsupported' ? undefined : Fake,
    now: () => now, online: () => server.online,
    read: id => { reads.push(id); return server.read(id); },
    changed: next => { receipts = next; },
  });
  session.sync(tasks);
  return { session, server, original, moved, sent, reads, Fake, expected,
    at(instant) { now = typeof instant === 'number' ? instant : Date.parse(instant); },
    receipt: (id = original.id) => receipts.find(row => row.id === id),
  };
}

for (const seed of SEEDS) {
  test('review reminder ' + seed + ' follows the same task after the response date moves, once per tab', async () => {
    const f = setup(seed);
    const { session, server, original, moved, expected } = f;
    await session.tick();
    assert.equal(f.receipt(), undefined);
    await session.enable(original);
    assert.equal(f.Fake.prompts, 0);
    assert.equal(f.receipt().at, Date.parse(expected.retiredReminderAt));
    server.read = async () => ({ ...moved, due: new Date(moved.due).toISOString() });
    session.sync([moved]);
    assert.equal(f.receipt().at, Date.parse(expected.reminderAt));
    f.at(expected.retiredReminderAt);
    await session.tick();
    assert.deepEqual(f.reads, []);
    assert.equal(f.sent.length, 0);
    f.at(expected.reminderAt);
    await Promise.all([session.tick(), session.tick(), session.tick()]);
    assert.deepEqual(f.reads, [original.id]);
    assert.equal(f.sent.length, 1);
    assert.equal(f.sent[0].title, 'Mission Control');
    assert.deepEqual(f.sent[0].options, { body: 'A review is due tomorrow. Open the agenda to check the time.' });
    assert.equal(f.receipt().state, 'pending');
    assert.equal(f.receipt().shown, undefined);
    f.sent[0].onshow();
    f.sent[0].onshow();
    assert.equal(f.receipt().state, 'delivered');
    assert.equal(f.receipt().shown, Date.parse(expected.reminderAt));
    f.at(expected.movedReviewAt);
    session.sync([{ ...moved, status: 'done' }]);
    await session.tick();
    assert.equal(f.receipt().state, 'delivered');
    assert.equal(f.sent.length, 1);
    assert(f.sent[0].closed);
    session.dispose();
    assert(f.sent[0].closed);
    const next = setup(seed);
    next.at(expected.reminderAt);
    await next.session.tick();
    assert.equal(next.receipt(), undefined);
    assert.equal(next.sent.length, 0);
  });
}

test('uses local calendar days across DST and skips nonexistent clock times', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/New_York';
    for (const [due, before, hours] of [
      ['2027-03-14T09:00:00-04:00', '2027-03-13T09:00:00-05:00', 23],
      ['2027-11-07T09:00:00-05:00', '2027-11-06T09:00:00-04:00', 25],
      ['2027-11-08T01:30:00-05:00', '2027-11-07T01:30:00-04:00', 25],
    ]) {
      const schedule = reviewTime(due);
      assert.equal(schedule.at, Date.parse(before));
      assert.equal(schedule.due - schedule.at, hours * 3_600_000);
    }
    for (const invalid of ['No due date', '', '2027-03-30', '2027-02-29T10:00:00Z',
      '2027-03-14T02:30:00', '2027-03-15T02:30:00', '2027-03-10T25:00:00Z']) {
      assert.equal(reviewTime(invalid), undefined);
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('a permission request needs a click and a late grant cannot revive a canceled, replaced or signed-out tab', async () => {
  for (const action of ['cancel', 'move', 'logout']) {
    const f = setup('A', 'default');
    const pending = deferred();
    f.Fake.requestPermission = () => { f.Fake.prompts++; return pending.value; };
    await f.session.tick();
    assert.equal(f.Fake.prompts, 0);
    const prompt = f.session.enable(f.original);
    await f.session.enable(f.original);
    assert.equal(f.Fake.prompts, 1);
    if (action === 'cancel') f.session.disable(f.original.id);
    if (action === 'move') f.session.sync([f.moved]);
    if (action === 'logout') f.session.dispose();
    pending.finish(f.Fake.permission = 'granted');
    await prompt;
    f.at(f.expected.retiredReminderAt);
    await f.session.tick();
    assert.notEqual(f.receipt()?.state, 'armed');
    assert.equal(f.sent.length, 0);
  }
});

test('denial, dismissal, revocation and missing support give distinct feedback without a notification', async () => {
  for (const [permission, state] of [['denied', 'blocked'], ['default', 'dismissed'], ['unsupported', 'unsupported']]) {
    const f = setup('A', permission);
    f.Fake.requestPermission = async () => 'default';
    await f.session.enable(f.original);
    assert.equal(f.receipt().state, state);
    assert.equal(f.sent.length, 0);
  }
  const f = setup();
  await f.session.enable(f.original);
  f.Fake.permission = 'denied';
  f.at(f.expected.retiredReminderAt);
  await f.session.tick();
  assert.equal(f.receipt().state, 'blocked');
  assert.equal(f.reads.length, 0);
});

test('fresh reads reject an obsolete date, a completed task, reassignment, a different file and an unverified record', async () => {
  for (const patch of [{ due: '2027-08-01T11:45:00Z' }, { status: 'done' }, { owner: 'Other' },
    { id: 'other' }, { matterId: 'other' }, { title: 'Different' }, null]) {
    const f = setup();
    f.server.read = async () => {
      if (!patch) throw Error('Task read failed');
      return { ...f.original, ...patch };
    };
    await f.session.enable(f.original);
    f.at(f.expected.retiredReminderAt);
    await f.session.tick();
    assert.equal(f.receipt().state, patch ? 'changed' : 'unverified');
    assert.equal(f.sent.length, 0);
  }
});

test('a pending read cannot send after a local move, completion, cancellation, expiry or logout', async () => {
  for (const change of ['move', 'done', 'cancel', 'expired', 'logout', 'offline', 'blocked']) {
    const f = setup();
    const pending = deferred();
    f.server.read = () => pending.value;
    await f.session.enable(f.original);
    f.at(f.expected.retiredReminderAt);
    const tick = f.session.tick();
    assert.equal(f.receipt().state, 'checking');
    if (change === 'move') f.session.sync([f.moved]);
    if (change === 'done') f.session.sync([{ ...f.original, status: 'done' }]);
    if (change === 'cancel') f.session.disable(f.original.id);
    if (change === 'expired') f.at(f.expected.reviewAt);
    if (change === 'logout') f.session.dispose();
    if (change === 'offline') f.server.online = false;
    if (change === 'blocked') f.Fake.permission = 'denied';
    pending.finish(f.original);
    await tick;
    assert.equal(f.sent.length, 0);
    if (change === 'move') assert.equal(f.receipt().at, Date.parse(f.expected.reminderAt));
  }
});

test('an older read cannot send after a save or reconnect starts a second check', async () => {
  for (const reason of ['save', 'reconnect']) {
    const f = setup();
    const older = deferred();
    const newer = deferred();
    f.server.read = () => older.value;
    f.session.sync([f.original], new Set([f.original.id]));
    await f.session.enable(f.original);
    assert.equal(f.receipt().state, 'waiting');
    f.session.sync([f.original]);
    f.at(f.expected.retiredReminderAt);
    const oldTick = f.session.tick();
    assert.equal(f.receipt().state, 'checking');
    if (reason === 'save') f.session.sync([f.original], new Set([f.original.id]));
    else { f.server.online = false; await f.session.tick(); }
    assert.equal(f.receipt().state, reason === 'save' ? 'waiting' : 'offline');
    f.server.online = true;
    f.server.read = () => newer.value;
    f.session.sync([f.original]);
    assert.equal(f.reads.length, 2);
    older.finish(f.original);
    await oldTick;
    assert.equal(f.receipt().state, 'checking');
    assert.equal(f.sent.length, 0);
    newer.finish(f.moved);
    await f.session.tick();
    assert.equal(f.receipt().state, 'changed');
    assert.equal(f.sent.length, 0);
  }
});

test('offline or pending changes pause the check and a missed reminder is never sent late', async () => {
  const f = setup();
  f.server.online = false;
  await f.session.enable(f.original);
  assert.equal(f.receipt().state, 'offline');
  f.at(f.expected.retiredReminderAt);
  await f.session.tick();
  assert.equal(f.reads.length, 0);
  f.server.online = true;
  f.session.sync([f.original], new Set([f.original.id]));
  assert.equal(f.receipt().state, 'waiting');
  f.at(Date.parse(f.expected.retiredReminderAt) + 60_000);
  f.session.sync([f.original]);
  await f.session.tick();
  assert.equal(f.receipt().state, 'expired');
  assert.equal(f.sent.length, 0);
  const late = setup('A', 'default');
  late.at(late.expected.reviewAt);
  await late.session.enable(late.original);
  assert.equal(late.Fake.prompts, 0);
  assert.equal(late.receipt().state, 'expired');
});

test('a constructor exception, browser error or missing onshow never counts as delivery or triggers an automatic retry', async () => {
  for (const fault of ['constructor', 'error', 'silent']) {
    const f = setup();
    f.Fake.fail = fault === 'constructor';
    await f.session.enable(f.original);
    f.at(f.expected.retiredReminderAt);
    await f.session.tick();
    const late = f.sent[0]?.onshow;
    if (fault === 'error') f.sent[0].onerror();
    f.at(Date.parse(f.expected.retiredReminderAt) + 20_000);
    await f.session.tick();
    late?.();
    assert.equal(f.receipt().state, fault === 'silent' ? 'unverified' : 'failed');
    assert.equal(f.receipt().shown, undefined);
    assert.equal(f.reads.length, 1);
  }
});
