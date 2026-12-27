'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeScenario, SEEDS, toWorkspace } = require('./scenarios/seeds.cjs');

// The history formatter captures the zone on import. Match the browser before loading it.
process.env.TZ = 'America/Phoenix';
const { buildHandoff } = require('../lib/handoff');

function setup(seed = 'A') {
  const { db, jobs, today, date, stamp, uid } = makeScenario(seed);
  const { input, expected } = jobs.handoff;
  const data = toWorkspace(db);
  const matter = data.matters.find(m => m.id === input.matterId);
  const read = () => buildHandoff(matter, data, today);
  return { db, input, expected, today, date, stamp, uid, data, matter, read };
}

for (const seed of SEEDS) {
  test('handoff ' + seed + ' identifies the clinic correction, original report and exact missing item', () => {
    const { data, matter, read, input, expected, today, date } = setup(seed);
    assert.equal(matter.claimNumber, input.claim);
    assert.equal(matter.stage, expected.stage);
    // The order of the returned notes and log entries must not determine the result.
    matter.notes.reverse();
    data.activity.reverse();
    const before = JSON.stringify(data);
    const result = read();
    assert.equal(JSON.stringify(data), before);
    assert.equal(result.owner, matter.owner);
    assert.equal(result.canAdd, true);
    assert.equal(result.next, undefined);
    assert.equal(result.sources[0].day, today);
    assert.equal(result.sources[0].label, 'Activity note');
    const notes = result.sources.filter(s => s.type === 'Notes');
    assert.equal(notes.length, 2);
    assert.equal(notes[0].id, 'note-' + expected.sourceId);
    assert.equal(notes[0].day, today);
    assert.match(notes[0].timing, /7:15/);
    assert.equal(notes[0].summary, expected.change + ' The earlier phone report was incorrect.');
    assert.equal(notes[1].day, date(-4));
    assert.match(notes[1].summary, /bill and all visit notes were together/);
    assert.equal(result.documents.records.label, 'Unconfirmed');
    assert.deepEqual(result.documents.bills, { label: 'Marked complete', day: date(-1) });
    assert.deepEqual(result.requests.map(r => [r.matterId, r.waitingOn, r.subject]),
      [[input.matterId, expected.provider, expected.missing]]);
  });

  test('handoff ' + seed + ' reads the same dated staff task in fresh workspace snapshots', () => {
    const { db, input, expected, today, uid } = setup(seed);
    // Model a confirmed row. The browser test covers actual dialog submission.
    db.tasks.push({ id: uid(980), matter_id: input.matterId, owner: input.owner, title: input.taskTitle,
      priority: 'medium', status: 'open', due_at: new Date(expected.dueAt).toISOString() });
    for (const data of [toWorkspace(db), toWorkspace(db)]) {
      const file = data.matters.find(m => m.id === input.matterId);
      const { next } = buildHandoff(file, data, today);
      assert.equal(next.count, 1);
      assert.equal(next.day, input.dueDay);
      assert.equal(next.time, Date.parse(input.dueDay + 'T09:00:00-07:00'));
      assert.equal(next.task.owner, 'Doug');
      assert.equal(next.task.matterId, input.matterId);
      assert.equal(next.task.id, uid(980));
      assert.equal(next.task.title, input.taskTitle);
    }
  });
}

test('other files, temporary records and unconfirmed dates cannot displace the two saved notes', () => {
  const { data, matter, read, uid, stamp, input, expected } = setup();
  const base = { matterId: input.matterId, createdAt: stamp(0, 7, 59) };
  matter.notes.push(
    { ...base, id: uid(952), matterId: uid(4), body: 'Different file' },
    { ...base, id: 'note-' + uid(953), body: 'Optimistic entry' },
    { ...base, id: uid(954), createdAt: '2027-02-30', body: 'Invalid day' },
    { ...base, id: uid(955), createdAt: stamp(1), body: 'Future day' },
  );
  data.activity.push({ ...base, id: 'activity-' + uid(956), type: 'note', summary: 'Unconfirmed activity' });
  for (let i = 0; i < 12; i++) data.activity.push({
    ...base, id: uid(960 + i), type: 'call', summary: 'Call log ' + i, createdAt: stamp(0, 7, 20 + i),
  });
  const result = read();
  assert.equal(result.otherDates, 2);
  assert.equal(result.sources.length, 4);
  assert.deepEqual(result.sources.slice(0, 2).map(entry => entry.summary), ['Call log 11', 'Call log 10']);
  assert.equal(result.sources[2].id, 'note-' + expected.sourceId);
  assert.match(result.sources[3].summary, /Initial phone report/);
  assert.doesNotMatch(JSON.stringify(result), /Different file|Optimistic entry|Unconfirmed activity|Invalid day|Future day/);
});

test('an order, a partial receipt or an old date cannot mark missing documents complete', () => {
  const { data, matter, read, date } = setup();
  const m = data.milestones.find(m => m.matterId === matter.id);
  Object.assign(m, { recordsReceivedAt: date(-2), medicalRecordsCompleteAt: date(-4), medicalBillsCompleteAt: date(1) });
  assert.deepEqual(read().documents.records, { label: 'Unconfirmed' });
  assert.deepEqual(read().documents.bills, { label: 'Check completion date' });
  m.medicalBillsCompleteAt = '2027-04-31';
  assert.deepEqual(read().documents.bills, { label: 'Check completion date' });
  m.medicalBillsCompleteAt = undefined;
  assert.deepEqual(read().documents.bills, { label: 'Marked complete · Date unknown' });
  data.milestones = [];
  assert.deepEqual(read().documents, { records: { label: 'Unconfirmed' }, bills: { label: 'Unconfirmed' } });
});

test('the first open task uses the directory ordering and keeps the right task owner', () => {
  const { data, matter, read, stamp, uid } = setup();
  const base = { matterId: matter.id, owner: 'Garrick', priority: 'high', status: 'open', title: 'File check' };
  data.tasks.push(
    { ...base, id: uid(990), due: stamp(-3), status: 'done' },
    { ...base, id: uid(991), due: 'No due date' },
    { ...base, id: uid(992), due: stamp(2, 11) },
    { ...base, id: uid(993), due: stamp(2, 9), owner: 'Doug' },
  );
  assert.equal(read().next.count, 3);
  assert.equal(read().next.task.id, uid(993));
  assert.equal(read().next.task.owner, 'Doug');
  matter.status = 'Closed';
  assert.equal(read().canAdd, false);
  matter.status = 'Active';
  matter.archived = true;
  assert.equal(read().canAdd, false);
});

test('an entry preserves the exact original body and separates its log day from a reported date', () => {
  const { data, matter, read, stamp, date, uid } = setup();
  const body = 'Original entry\n' + 'Long note. '.repeat(90) + '\nEnd of note.';
  matter.notes.push({ id: uid(998), matterId: matter.id, body, createdAt: stamp(0, 7, 58) });
  data.activity.push({ id: uid(999), matterId: matter.id, type: 'call', summary: 'Inbound call · ' + date(-3),
    createdAt: stamp(0, 7, 59) });
  const { sources } = read();
  assert.equal(sources[0].label, 'Inbound call');
  assert.equal(sources[0].day, date());
  assert.equal(sources[0].summary, 'Inbound call · ' + date(-3));
  assert.equal(sources[1].summary, body);
});
