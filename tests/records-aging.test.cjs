const test = require('node:test');
const assert = require('node:assert/strict');
const { recordsAging } = require('../lib/records-aging');
const { SEEDS, makeScenario, toWorkspace } = require('./scenarios/seeds.cjs');

for (const seed of SEEDS) {
  test('bottlenecks ' + seed + ' checks every open file, then removes only the newly complete file', () => {
    const { db, today, jobs, uid } = makeScenario(seed);
    const { input, expected } = jobs.bottlenecks;
    const run = () => recordsAging(toWorkspace(db), today, input.thresholdDays);
    const report = run();
    assert.equal(report.activeCount, expected.activeCount);
    assert.equal(report.completeCount, 2);
    assert.deepEqual(report.within.map(row => [row.matterId, row.days]), [[uid(6), 21], [uid(7), 2]]);
    assert.equal(report.unknown.length, 5);
    assert.equal(report.activeCount, report.over.length + report.within.length + report.unknown.length + report.completeCount);
    assert.deepEqual(report.over.map(({ matterId, client, owner, day, days, providers }) => ({
      matterId, client, owner, day, days, provider: providers[0].name, missing: providers[0].requests[0].subject,
    })), [...expected.rows].sort((a,b) => b.days - a.days));
    for (const row of report.over) {
      const marker = db.matter_milestones.find(m => m.matter_id === row.matterId);
      assert.equal(row.recordsComplete, marker.medical_records_complete);
      assert.equal(row.billsComplete, marker.medical_bills_complete);
      assert.equal(row.next, db.matters.find(m => m.id === row.matterId).next_action);
      assert.equal(row.providers[0].requests[0].next, db.waiting_items.find(w => w.matter_id === row.matterId).next_step);
    }
    const clinic = db.matter_milestones.find(m => m.matter_id === input.resolveId);
    clinic.records_received_at = today;
    assert.deepEqual(run().over, report.over);
    clinic.medical_records_complete = true;
    clinic.medical_records_complete_at = today;
    const after = run();
    assert.deepEqual(after.over.map(row => row.matterId).sort(), [...expected.remainingIds].sort());
    assert.equal(after.completeCount, 3);
    assert(db.waiting_items.some(item => item.matter_id === input.resolveId));
  });
}

test('threshold uses strict calendar days, handles the DST boundary, and rejects invalid inputs', () => {
  const today = '2026-03-29';
  const dates = ['2026-03-07T00:00:00Z', '2026-03-08', today, undefined, '2026-03-30', '2026-02-30', '2026-03-07bad'];
  const data = {
    matters: dates.map((_, i) => ({ id: String(i), status: 'Active', client: 'Practice', stage: 'Litigation' })),
    milestones: dates.map((day, i) => ({ matterId: String(i), recordsFirstOrderedAt: day })),
    contacts: [], waitingOn: [],
  };
  const report = recordsAging(data, today);
  assert.deepEqual(report.over.map(r => [r.day, r.days]), [['2026-03-07', 22]]);
  assert.deepEqual(report.within.map(r => r.days), [21, 0]);
  assert.deepEqual(report.unknown.map(r => r.dateIssue), ['missing', 'future', 'invalid', 'invalid']);
  assert(report.unknown.every(r => r.days === undefined));
  assert.equal(recordsAging(data, today, 22).over.length, 0);
  assert.equal(recordsAging(data, today, 0).over.length, 2);
  assert.equal(recordsAging(data, '2026-02-29'), undefined);
  for (const threshold of [-1, 1.5, NaN, Infinity, '21', null]) {
    assert.equal(recordsAging(data, today, threshold), undefined);
  }
});

test('separate completion checks and exact provider matches prevent guessing from other waiting items', () => {
  const data = {
    matters: [{ id: 'x', client: 'Test', owner: 'One', status: 'Active', notes: [{ body: 'Do not copy' }] }],
    milestones: [{ matterId: 'x', recordsFirstOrderedAt: '2026-04-01', medicalRecordsCompleteAt: '2026-04-30' }],
    contacts: [
      { matterId: 'other', name: 'Another provider', role: 'provider' },
      { matterId: 'x', name: 'Bill Review', role: 'adjuster' },
      { matterId: 'x', name: 'Clinic A', role: 'provider', phone: 'Do not copy' },
      { matterId: 'x', name: 'Clinic B', role: 'provider' },
    ],
    waitingOn: [
      { matterId: 'x', waitingOn: 'Another provider', subject: 'Wrong file' },
      { matterId: 'x', waitingOn: 'Bill Review', subject: 'Wrong contact role' },
      { matterId: 'x', waitingOn: 'Clinic', subject: 'Partial match' },
      { matterId: 'other', waitingOn: 'Clinic B', subject: 'Wrong request' },
      { matterId: 'x', waitingOn: 'clinic   B ', subject: 'Notes', next: 'Check dates', age: '1 day' },
      { matterId: 'x', waitingOn: 'Clinic B', subject: 'Bill' },
    ],
  };
  const inspect = () => recordsAging(data, '2026-05-01');
  const [row] = inspect().over;
  assert.equal(row.days, 30);
  assert.deepEqual(row.providers, [
    { name: 'Clinic B', requests: [{ subject: 'Notes', next: 'Check dates' }, { subject: 'Bill', next: '' }] },
    { name: 'Clinic A', requests: [] },
  ]);
  assert.doesNotMatch(JSON.stringify(row), /Do not copy/);
  assert.equal(row.recordsComplete, false);
  assert.equal(row.billsComplete, false);
  data.milestones[0].medicalRecordsComplete = true;
  assert.equal(inspect().over[0].billsComplete, false);
  data.milestones[0].medicalBillsComplete = true;
  assert.equal(inspect().over.length, 0);
});

test('a local owner filter keeps the full open count and never changes underlying data', () => {
  const { db, today, jobs } = makeScenario();
  const data = toWorkspace(db);
  const before = structuredClone(data);
  const { rows, activeCount } = jobs.bottlenecks.expected;
  const filtered = recordsAging(data, today, 21, 'Doug');
  assert.equal(filtered.activeCount, activeCount);
  assert.deepEqual(filtered.over.map(r => r.matterId), rows.filter(r => r.owner === 'Doug').map(r => r.matterId));
  assert.deepEqual(filtered.owners, ['Doug', 'Garrick']);
  assert.equal(filtered.scopeCount, filtered.over.length + filtered.within.length + filtered.unknown.length + filtered.completeCount);
  assert.deepEqual(data, before);
});
