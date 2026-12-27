'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { reviewReceipt } = require('../lib/receipt-review');
const { recordsAging } = require('../lib/records-aging');
const { SEEDS, makeScenario, toWorkspace } = require('./scenarios/seeds.cjs');

for (const seed of SEEDS) {
  test(seed + ' · an open provider request survives the file being marked complete', () => {
    const scenario = makeScenario(seed);
    const data = toWorkspace(scenario.db);
    for (const [n, categories] of [[3, ['records']], [4, ['bills']], [5, ['records', 'bills']]]) {
      const id = scenario.uid(n);
      const matter = data.matters.find(row => row.id === id);
      const milestone = data.milestones.find(row => row.matterId === id);
      const item = data.waitingOn.find(row => row.matterId === id);
      const aging = recordsAging(data, scenario.today).over.find(row => row.matterId === id);
      const read = () => reviewReceipt(matter, data, scenario.today);
      assert.deepEqual(read().conflicts, [], 'Unchecked categories remain ordinary requests');
      milestone.medicalBillsComplete = milestone.medicalRecordsComplete = true;
      milestone.recordsReceivedAt = scenario.today;
      item.age = '99 days';
      const before = structuredClone(data);
      const result = read();
      assert.equal(result.firstOrderDay, aging.day);
      assert.equal(result.firstOrderDays, aging.days);
      assert.deepEqual(result.conflicts, [{
        id: item.id, provider: item.waitingOn, subject: item.subject, next: item.next, categories,
      }]);
      assert.deepEqual(data, before, 'Checking an apparent mismatch cannot alter the record');
      data.waitingOn = data.waitingOn.filter(q => q.id !== item.id);
      assert.deepEqual(read().conflicts, []);
      assert.equal(read().recordsComplete, true);
      assert.equal(read().billsComplete, true);
    }
  });
}

function setup() {
  const matter = { id: 'file', stage: 'Demand', status: 'Active' };
  const milestone = { matterId: 'file', medicalRecordsComplete: true, medicalBillsComplete: true };
  const request = { id: 'q1', matterId: 'file', subject: 'Report and bill', waitingOn: 'Clinic West',
    next: 'Confirm with records office', age: '16 days' };
  const data = {
    milestones: [milestone], waitingOn: [request],
    contacts: [{ matterId: 'file', role: 'provider', name: 'Clinic West', phone: 'Do not copy' }],
  };
  return { matter, milestone, request, data, read: (today = '2028-03-12') => reviewReceipt(matter, data, today) };
}

test('only active Treatment and Demand matters are eligible', () => {
  const { matter, read } = setup();
  assert.equal(read().matterId, 'file');
  for (const patch of [{ stage: 'Intake' }, { stage: 'Litigation' }, { stage: 'Resolution' },
    { status: 'Closed' }, { status: ' File Closed ' }, { status: 'Declined' }, { archived: true }, { id: ' ' }]) {
    const { matter, read } = setup();
    Object.assign(matter, patch);
    assert.equal(read(), undefined);
  }
  matter.stage = 'Treatment';
  assert.equal(read().conflicts.length, 1);
  for (const date of ['', '2027-02-29', '2028-03-12T00:00:00Z']) assert.equal(read(date), undefined);
});

test('provider role, recipient and request must match the exact matter', () => {
  const { data, request, read } = setup();
  data.contacts.push(
    { matterId: 'other', role: 'provider', name: 'Clinic East' },
    { matterId: 'file', role: 'adjuster', name: 'Carrier' },
    { matterId: 'file', role: 'provider', name: 'Clinic West' },
  );
  data.waitingOn.push(
    { ...request, id: 'q2', matterId: 'other' }, { ...request, id: 'q3', waitingOn: 'Clinic' },
    { ...request, id: 'q4', waitingOn: 'Clinic East' }, { ...request, id: 'q5', waitingOn: 'Carrier' },
    { ...request, id: 'q6', subject: ' ' }, { ...request, id: '' }, { ...request, id: 'q7', waitingOn: '' },
  );
  request.waitingOn = '  CLINIC   west ';
  assert.deepEqual(read().conflicts, [{ id: 'q1', provider: 'Clinic West', subject: request.subject,
    next: request.next, categories: ['records', 'bills'] }]);
  data.milestones[0].matterId = 'other';
  assert.deepEqual(read().conflicts, []);
});

test('a subject can match one or both checked categories, independently of next steps and old dates', () => {
  const { request, milestone, read } = setup();
  for (const [subject, categories] of [
    ['Chart notes', ['records']], ['MRI report', ['records']], ['Medical records', ['records']],
    ['Itemized statement', ['bills']], ['Billing records', ['bills']], ['Invoice', ['bills']],
    ['Visit notes / itemized bill', ['records', 'bills']], ['Medical records and UB-04', ['records', 'bills']],
    ['Billing address', []], ['Records release', []], ['Appointment', []], ['Bill reduction', []],
  ]) {
    request.subject = subject;
    assert.deepEqual(read().conflicts[0]?.categories || [], categories, subject);
  }
  request.subject = 'Report and bill';
  milestone.medicalRecordsCompleteAt = milestone.medicalBillsCompleteAt = '2028-03-09';
  milestone.medicalBillsComplete = false;
  assert.deepEqual(read().conflicts[0].categories, ['records']);
  milestone.medicalRecordsComplete = false;
  assert.deepEqual(read().conflicts, []);
});

test('first order uses the saved calendar day and never assigns an age to a provider', () => {
  const { milestone, read } = setup();
  milestone.recordsReceivedAt = '2028-03-10';
  for (const [date, issue, days] of [[undefined, 'missing'], ['2028-02-30', 'invalid'],
    ['2028-02-20bad', 'invalid'], ['2028-03-13', 'future'], ['2028-03-12', undefined, 0],
    ['2028-03-01T00:00:00Z', undefined, 11], ['2028-02-29', undefined, 12]]) {
    milestone.recordsFirstOrderedAt = date;
    const result = read();
    assert.equal(result.dateIssue, issue);
    assert.equal(result.firstOrderDays, days);
    assert.equal(result.firstOrderDay, issue === 'missing' || issue === 'invalid' ? undefined : date.slice(0, 10));
    assert.deepEqual(Object.keys(result.conflicts[0]).sort(), ['categories', 'id', 'next', 'provider', 'subject']);
  }
});
