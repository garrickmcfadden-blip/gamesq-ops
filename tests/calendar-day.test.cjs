const test = require('node:test');
const assert = require('node:assert/strict');
const { localDay, dayGap, taskUrgencyWeight } = require('../lib/calendar-day');
const { buildKpis, buildWarnings, buildLitigationDeadlines } = require('../lib/kpi');

function withZone(t, zone) {
  const saved = process.env.TZ;
  t.after(() => {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  });
  process.env.TZ = zone;
}

test('date-only values stay fixed and timestamps follow the browser calendar', t => {
  withZone(t, 'America/Phoenix');
  assert.equal(localDay('2028-02-29'), '2028-02-29');
  assert.equal(localDay(new Date('2028-02-29T00:00:00Z')), '2028-02-28');
  assert.equal(localDay('2027-01-01T06:59:59.999999+00:00'), '2026-12-31');
  assert.equal(localDay('2027-01-01 07:00:00+00'), '2027-01-01');
  assert.equal(localDay('2027-01-01T00:01'), '2027-01-01');
  for (const value of [undefined, new Date(NaN), 'No due date', '', '2027-02-29', '2027-04-31T12:00:00Z', '2027-01-01T25:00', '2027-01-01oops']) {
    assert.equal(localDay(value), undefined);
  }
  assert.equal(dayGap('2028-02-28', '2028-03-01'), 2);
  assert.equal(dayGap('2028-03-01', '2028-02-28'), -2);
  assert.ok(Number.isNaN(dayGap('2027-02-29', '2027-03-01')));
});

test('the full local day belongs to Today and the preceding afternoon is overdue', t => {
  withZone(t, 'America/Phoenix');
  const weight = due => taskUrgencyWeight(due, '2026-12-26');
  assert.equal(weight('2026-12-26T06:59:59Z'), 100);
  assert.equal(weight('2026-12-26T07:00:00Z'), 90);
  assert.equal(weight('2026-12-26T09:00:00-07:00'), 90);
  assert.equal(weight('2026-12-27T06:59:59Z'), 90);
  assert.equal(weight('2026-12-27T07:00:00Z'), 80);
  assert.equal(weight('2026-12-29'), 80);
  assert.equal(weight('2026-12-30'), 60);
  assert.equal(weight('2027-01-02'), 60);
  assert.equal(weight('2027-01-03'), 20);
  assert.equal(weight('No due date'), 10);
  assert.equal(weight('2027-02-29'), 10);
  assert.equal(weight('12/26/2026'), 90);
});

test('calendar counts and milestone labels survive DST transitions', t => {
  withZone(t, 'America/New_York');
  assert.equal(localDay('2027-03-14T02:30:00'), undefined);
  assert.equal(dayGap('2027-03-13', '2027-03-15'), 2);
  assert.equal(dayGap('2027-11-06', '2027-11-08'), 2);
  const milestones = { matterId: 'a', defendantAnswerReceivedAt: '2027-03-01T00:00:00+00:00',
    mediationScheduledAt: '2027-03-15T00:00:00Z', trialDate: '2027-03-16T00:00:00Z' };
  const deadlines = buildLitigationDeadlines(milestones, '2027-03-01');
  assert.equal(deadlines[0].due.slice(0, 10), '2027-04-10');
  assert.equal(deadlines[1].due.slice(0, 10), '2027-03-31');
  assert.equal(deadlines[3].status, 'soon');
  assert.equal(deadlines[4].status, 'upcoming');
  assert.equal(buildLitigationDeadlines(milestones, '2027-03-15')[3].status, 'soon');
  assert.equal(buildLitigationDeadlines(milestones, '2027-03-16')[3].status, 'overdue');
});

test('KPIs and warnings agree and ignore unrelated, archived, undated or completed tasks', t => {
  withZone(t, 'America/Phoenix');
  const matters = [{id: 'live', lastActivity: 'today'}, {id: 'closed', archived: true, lastActivity: ''}];
  const task = {matterId: 'live', title: 'Follow up', due: '2026-12-26T05:00:00Z', status: 'waiting'};
  const tasks = [task, {...task, status:'done'}, {...task, matterId:'closed'}, {...task, matterId:'missing'},
    {...task, due:'No due date'}, {...task, due:'2026-12-26T16:30:00Z'}];
  const day = '2026-12-26';
  const stats = buildKpis(matters, tasks, [], day);
  assert.equal(stats.find(stat => stat.label === 'Overdue Tasks').value, '1');
  assert.deepEqual(buildWarnings(matters, tasks, [{matterId:'closed', trialDate:'2025-01-01'}], undefined, day), [
    {matterId:'live', label:'Overdue task', detail:'Follow up', severity:'high'}
  ]);
});

test('activity metrics use dated notes and logs, separating unknown and closed matters',()=>{
 const matters=['a','b','c','d'].map(id=>({id,notes:id==='b'?[{createdAt:'2026-12-26'}]:[],status:id==='d'?'Closed':'Active',lastActivity:'today'}));
 const activity=[{matterId:'a',createdAt:'2026-12-12'}];
 const metric=buildKpis(matters,[],[],'2026-12-26',activity,14).find(r=>r.label==='Activity to review');
 assert.equal(metric.value,'1');
 assert.match(metric.detail,/1 undated open/);
});
