const test = require('node:test');
const assert = require('node:assert/strict');
const { buildMatterHistory, filterHistory } = require('../lib/matter-history');
const { touchText } = require('../lib/daily-brief');

const today = '2026-10-20';
const matter = { id: 'x', stage: 'Demand', status: 'Active', notes: [] };
const base = { matterId: 'x', id: 'example' };
const entries = (data, extra) => buildMatterHistory({ ...matter, ...extra }, {
  activity: [], tasks: [], milestones: [], events: [], ...data,
});
const ids = result => result.visible.map(item => item.id);

test('only includes notes, activity, tasks, events and milestones of the selected matter', () => {
  const other = { matterId: 'y', id: 'other' };
  const rows = entries({
    activity: [other], events: [other, { id: 'firm' }], tasks: [other],
    milestones: [{ ...other, trialDate: today }],
  }, { notes: [other] });
  assert.deepEqual(rows.map(e => e.id), ['status']);
  assert.equal(rows[0].day, undefined);
});

test('log dates and dates reported in contact notes stay distinct', () => {
  const summary = touchText('attempted', '2026-10-01');
  const rows = entries({ activity: [
    { ...base, type: 'note', summary, createdAt: today },
    { ...base, id: '2', type: 'note', summary: 'Attempted', createdAt: today },
    { ...base, id: '3', type: 'email', summary: 'Check', createdAt: today },
  ] });
  const hits = filterHistory(rows, today, '', 'Communications').visible;
  assert.equal(hits.length, 2);
  assert.equal(hits[0].day, today);
  assert.equal(hits[0].timing, 'Logged');
  assert.equal(hits[0].summary, summary);
  assert.deepEqual(ids(filterHistory(rows, today, 'atTemPted 2026-10-01')), ['activity-example']);
});

test('date groups distinguish timestamps, calendar days and missing or invalid dates', () => {
  const rows = entries({
    events: [{ ...base, startsAt: today + 'T10:45:00', title: 'Hearing' }],
    tasks: [{ ...base, title: 'Call', status: 'done', due: today }],
    milestones: [{ ...base, demandSentAt: today + 'T00:00:00+14:00', medicalBillsComplete: true }],
  }, { notes: [{ ...base, body: 'First', createdAt: today + 'T09:30' },
    { ...base, id: '2', body: 'Second', createdAt: '2026-02-31' }] });
  const result = filterHistory(rows, today);
  assert.deepEqual(ids(result).slice(0, 4), ['event-example', 'note-example', 'task-example', 'demandSentAt']);
  assert.match(result.visible[0].timing, /^Scheduled 10:45/);
  assert.match(result.visible[1].timing, /^Created 9:30/);
  assert.equal(result.visible[2].timing, 'Due');
  assert.equal(result.visible[3].day, today);
  assert.equal(result.visible[3].instant, undefined);
  assert.deepEqual(ids(filterHistory(rows, today, '', 'All types', 'Undated')), ['note-2', 'status', 'medicalBillsComplete']);
});

test('future dates sort nearest first and filters run across all entries before display limits', () => {
  const tasks = Array.from({ length: 25 }, (_, i) => ({
    ...base, id: String(i), title: 'Request ' + i, status: 'waiting', owner: 'Example', due: 'No due date',
  }));
  const rows = entries({ tasks, milestones: [{ ...base, trialDate: '2027-02-01', mediationScheduledAt: '2026-11-02' }] });
  const result = filterHistory(rows, today, '', 'All types', 'Future');
  assert.deepEqual(result.counts, [28, 0, 2, 26]);
  assert.deepEqual(ids(result), ['mediationScheduledAt', 'trialDate']);
  assert.deepEqual(ids(filterHistory(rows, today, 'Example 24 waiting', 'Tasks', 'Undated')), ['task-24']);
  assert.deepEqual(ids(filterHistory(rows, today, 'Example 24', 'Tasks', 'Through today')), []);
});
test('reported text message date is distinct from creation date',()=>{
 const {buildMatterHistory}=require('../lib/matter-history');
 const rows=buildMatterHistory({id:'i',notes:[]},{activity:[{matterId:'i',id:'one',type:'note',
  createdAt:'2026-12-26',summary:'Inbound text · 2026-12-15 · Returned message'}],tasks:[],milestones:[],events:[]});
 const row=rows.find(r=>r.id==='activity-one');
 assert.equal(row.day,'2026-12-26');assert.equal(row.label,'Inbound text');assert.equal(row.communication,true);
});
