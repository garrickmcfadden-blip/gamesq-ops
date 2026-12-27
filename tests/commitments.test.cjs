'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { commitmentsForToday } = require('../lib/commitments');
const { SEEDS, makeScenario, toWorkspace } = require('./scenarios/seeds.cjs');

function zone(t, value) {
  const prior = process.env.TZ;
  process.env.TZ = value;
  t.after(() => {
    if (prior === undefined) delete process.env.TZ;
    else process.env.TZ = prior;
  });
}

for (const seed of SEEDS) test('morning ' + seed + ' identifies the next event, callback and exactly two late open tasks', t => {
  const scenario = makeScenario(seed);
  zone(t, scenario.timezoneId);
  const { matters, tasks, events } = toWorkspace(scenario.db);
  const { input, expected } = scenario.jobs.triage;
  const run = () => commitmentsForToday(matters, tasks, events, scenario.today, Date.parse(scenario.now));
  const { schedule, overdue } = run();
  assert.equal(schedule.length, 2);
  const [event, callback] = schedule;
  assert.equal(event.id, input.eventId);
  assert.equal(event.timing, 'next');
  assert.equal(event.at, Date.parse(expected.eventAt));
  assert.equal(event.client, expected.eventClient);
  assert.equal(event.title, expected.eventTitle);
  assert.equal(callback.id, input.callbackId);
  assert.equal(callback.at, Date.parse(expected.callbackAt));
  assert.equal(callback.client, input.client);
  assert.equal(callback.owner, expected.owner);
  assert.deepEqual(overdue.map(row => [row.id, row.owner, row.day, row.lateDays, row.client]),
    [...expected.overdue].reverse().map(row => [row.id, row.owner, row.day, row.days, row.client]));
  tasks.find(task => task.id === input.callbackId).status = 'done';
  assert.deepEqual(run().schedule, [event]);
  assert.deepEqual(run().overdue, overdue);
});

const matters = [{ id: 'a', client: 'Example', statute: '2027-05-07' }];
const task = (id, due) => ({ id, due, matterId: 'a', title: id, status: 'open' });
const event = (id, startsAt) => ({ id, startsAt, title: id, matterId: 'a' });

test('next event follows the clock, never choosing a date-only record or turning a past event into a task', t => {
  zone(t, 'America/Phoenix');
  const events = [event('late', '2027-05-07T19:00:00Z'), event('past', '2027-05-07T07:00:00-07:00'),
    event('no time', '2027-05-07'), event('early', '2027-05-07 15:00:00+00'),
    event('tomorrow', '2027-05-08T10:00-07:00'), event('bad', '2027-05-07T99:00:00')];
  const run = now => commitmentsForToday(matters, [task('callback', '2027-05-07T08:30:00-07:00')], events,
    '2027-05-07', Date.parse('2027-05-07T' + now + '-07:00'));
  const first = run('08:00:59');
  assert.deepEqual(first.schedule.map(row => row.id), ['early', 'callback', 'late', 'no time', 'past']);
  assert.equal(first.schedule[0].timing, 'next');
  assert.equal(first.schedule[3].at, undefined);
  const later = run('09:00:00');
  assert.deepEqual(later.schedule.filter(row => row.timing === 'next').map(row => row.id), ['late']);
  assert.deepEqual(later.overdue, []);
  assert(!run('14:00:00').schedule.some(row => row.timing === 'next'));
});

test('ages use local calendar boundaries, even across daylight saving and legacy date formats', t => {
  zone(t, 'America/New_York');
  const tasks = [task('six', '2027-03-09T23:59:00-05:00'), task('weekend', '3/14/2027'),
    task('boundary', '2027-03-15T04:00:00Z'), task('late', 'Overdue'), task('none', 'No due date')];
  const { overdue, schedule } = commitmentsForToday(matters, tasks, [], '2027-03-15', Date.parse('2027-03-15T08:00:00-04:00'));
  assert.deepEqual(overdue.map(row => row.lateDays), [6, 1, undefined]);
  assert.equal(schedule.length, 1);
  assert.equal(schedule[0].id, 'boundary');
  assert.equal(schedule[0].owner, 'Unassigned');
});

test('no inferred deadlines, unknown owners, unlinked tasks or inactive work in the active schedule', t => {
  zone(t, 'America/Phoenix');
  const today = '2027-05-07';
  const files = [...matters, { id: 'b', status: ' Closed ' }, { id: 'c', archived: true }];
  const tasks = ['b', 'c', 'missing'].map(id => ({ ...task(id, today), matterId: id }));
  const events = [{ ...event('firm', today), matterId: undefined }, { ...event('archived', today), matterId: 'c' }];
  const result = commitmentsForToday(files, tasks, events, today, Date.parse(today + 'T15:00Z'));
  assert.equal(result.schedule.length, 1);
  assert.equal(result.schedule[0].client, 'Firm calendar');
  assert.deepEqual(result.overdue, []);
});
