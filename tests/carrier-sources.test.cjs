'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SEEDS, makeScenario, toWorkspace } = require('./scenarios/seeds.cjs');
process.env.TZ = 'America/Phoenix';
const { carrierSources } = require('../lib/carrier-sources');
const { reviewReceipt } = require('../lib/receipt-review');

for (const seed of SEEDS) {
  const scenario = makeScenario(seed);
  const { jobs, date, today, uid } = scenario;

  test(seed + ' · a correction is logged later without proving receipt or erasing the earlier account', () => {
    const data = toWorkspace(scenario.db);
    const { input, expected } = jobs.handoff;
    const matter = data.matters.find(m => m.id === input.matterId);
    const read = () => carrierSources(matter, data.activity, today, date(-2));
    const rows = read();
    assert.deepEqual(rows.map(s => [s.id, s.kind, s.relation]), [
      ['activity-' + uid(507), 'Activity note', 'later'],
      ['note-' + expected.sourceId, 'Matter note', 'later'],
      ['note-' + uid(600), 'Matter note', 'earlier'],
    ]);
    assert.equal(rows[1].body, expected.change + ' The earlier phone report was incorrect.');
    assert.equal(rows[2].body, 'Initial phone report said the bill and all visit notes were together.');
    assert(rows.every(s => !s.reportedDay));
    const marker = data.milestones.find(m => m.matterId === matter.id);
    marker.medicalRecordsComplete = true;
    marker.recordsReceivedAt = today;
    assert.equal(reviewReceipt(matter, data, today).conflicts[0].subject, expected.missing);
    assert.deepEqual(read(), rows, 'Receipt flags cannot create or replace source entries');
  });

  test(seed + ' · the reported contact day stays fixed when a call is logged after a carrier update', () => {
    const { activity, matters } = toWorkspace(scenario.db);
    const { input, expected } = jobs.communication;
    const matter = matters.find(m => m.id === input.matterId);
    const read = rows => carrierSources(matter, rows, today, expected.carrierDay);
    const rows = read(activity);
    const call = rows.find(row => row.kind === 'Inbound call');
    const marker = rows.find(row => row.kind === 'Client conversation completed');
    for (const item of [call, marker]) {
      assert.equal(item.reportedDay, expected.conversationDay);
      assert.equal(item.loggedDay, seed === 'B' ? date(-1) : date(-4));
      assert.equal(item.relation, seed === 'B' ? 'later' : 'earlier');
    }
    assert(call.body.includes(expected.promise));
    assert.equal(rows.find(row => row.kind === 'Carrier update sent').relation, 'same');
    assert.equal(rows.find(row => row.kind === 'Outbound email').relation, 'same');
    assert.equal(rows.find(row => row.kind === 'Client contact attempted').reportedDay, expected.attemptDay);
    assert.deepEqual(read([...activity].reverse()), rows);
  });

  test(seed + ' · preserve the missed visit report and the separate future plan without inferring attendance', () => {
    const { activity, matters } = toWorkspace(scenario.db);
    const { input, expected } = jobs.followUp;
    const matter = matters.find(m => m.id === input.matterId);
    const rows = carrierSources(matter, activity, today, today);
    const plan = rows.find(s => s.kind === 'Visit scheduled');
    assert.equal(plan.reportedDay, date(-1));
    assert.equal(plan.loggedDay, date(-1));
    assert.equal(plan.relation, 'earlier');
    assert.equal(plan.body, 'Care · Visit scheduled · ' + expected.nextVisitDay + ' · As of ' + date(-1));
    const note = rows.find(s => s.id === 'note-' + uid(603));
    assert(note.body.includes(expected.missedDay) && note.body.includes(expected.nextVisitDay));
    assert.equal(note.reportedDay, undefined, 'No date inferred from free text');
    const later = carrierSources(matter, activity, date(60), today);
    assert.deepEqual(later, rows, 'Passing the scheduled day does not establish any outcome');
  });
}

test('similar names, a misplaced note, temporary IDs and blank entries cannot contaminate a file', () => {
  const { db, today, jobs, stamp, uid } = makeScenario('A');
  const { input } = jobs.resume;
  const { matters, activity } = toWorkspace(db);
  const file = matters.find(m => m.id === input.matterId);
  const note = { id: uid(889), matterId: file.id, createdAt: stamp(-1), body: '  Exact text.\nSecond line.  ' };
  file.notes = [note, { ...note, id: uid(890), matterId: input.otherMatterId }, { ...note, id: 'note-temp' },
    { ...note, id: uid(891), body: ' ' }];
  const item = { id: note.id, matterId: file.id, type: 'note', summary: '  Receipt logged.  ', createdAt: note.createdAt };
  activity.push(item, { ...item, id: 'activity-temp' }, { ...item, id: uid(892), summary: '' });
  const snapshot = structuredClone({ file, activity });
  const rows = carrierSources(file, activity, today, today);
  assert.deepEqual({ file, activity }, snapshot);
  assert.deepEqual(rows.map(r => [r.id, r.body]), [['activity-' + item.id, item.summary], ['note-' + note.id, note.body]]);
  assert.deepEqual(carrierSources({ ...file, id: '' }, activity, today), []);
});

test('Phoenix midnight, equivalent offsets, date-only and unknown timestamps sort consistently', () => {
  const today = '2027-05-07';
  const file = { id: 'x', notes: [
    ['b', '2027-05-07T07:00:00Z'], ['a', '2027-05-07T00:00:00-07:00'], ['c', '2027-05-07T06:59:59Z'],
    ['d', today], ['e', '2027-02-30'], ['f', '2027-05-08'], ['g', undefined],
  ].map(([id, createdAt]) => ({ id, matterId: 'x', createdAt, body: 'Entry ' + id })) };
  const rows = carrierSources(file, [], today, today);
  assert.deepEqual(rows.map(s => [s.id, s.loggedDay, s.relation]), [
    ['note-a', today, 'same'], ['note-b', today, 'same'], ['note-d', today, 'same'],
    ['note-c', '2027-05-06', 'earlier'], ['note-e', undefined, 'unknown'],
    ['note-f', undefined, 'unknown'], ['note-g', undefined, 'unknown'],
  ]);
  file.notes.reverse();
  assert.deepEqual(carrierSources(file, [], today, today), rows);
  for (const carrier of [undefined, '', '2027-02-30', '2027-05-08', '2027-05-07T00:00:00Z']) {
    assert(carrierSources(file, [], today, carrier).every(s => s.relation === 'unknown'));
  }
  assert(carrierSources(file, [], 'invalid', today).every(s => s.relation === 'unknown'));
});

test('malformed or future reports remain original evidence without a confirmed reported date', () => {
  const file = { id: 'x', notes: [] };
  const summaries = ['Carrier update sent · 2027-05-08', 'Care · Visit completed · 2027-05-08',
    'Care · Visit scheduled · 2027-05-12', 'Inbound text · 2027-02-30', 'Possible contact on 2027-05-01'];
  const activity = summaries.map((summary, i) => ({ id: String(i), matterId: file.id, createdAt: '2027-05-06',
    type: 'note', summary }));
  const rows = carrierSources(file, activity, '2027-05-07', '2027-05-06');
  assert.deepEqual(rows.map(s => s.body), summaries);
  assert(rows.every(s => s.kind === 'Activity note' && !s.reportedDay && s.relation === 'same'));
});
