const { test } = require('node:test');
const assert = require('node:assert/strict');
const { directoryTasks } = require('../lib/directory-tasks');

const today = '2026-12-26';
const task = (id, due, extra = {}) => ({
  id, title: id, matterId: 'first', priority: 'medium', status: 'open', owner: 'Doug', due, ...extra,
});

test('directory uses the earliest outstanding work across owners and omits completed tasks', () => {
  const entries = directoryTasks([
    task('undated', 'No due date', { priority: 'critical' }),
    task('complete', '2026-12-20', { status: 'done' }),
    task('later', '2026-12-28', { owner: 'Garrick' }),
    task('first', '2026-12-22', { status: 'in_progress' }),
    task('overdue', '2026-12-25', { priority: 'high' }),
    task('waiting', '2026-12-26', { matterId: 'second', status: 'waiting' }),
    task('also complete', '2026-12-22', { matterId: 'third', status: 'done' }),
  ], today);
  assert.equal(entries.get('first').task.id, 'first');
  assert.equal(entries.get('first').count, 4);
  assert.equal(entries.get('first').urgency, 100);
  assert.equal(entries.get('second').task.id, 'waiting');
  assert.equal(entries.get('second').time, undefined);
  assert.equal(entries.get('second').count, 1);
  assert.equal(entries.has('third'), false);
});

test('a day stays a day, timed tasks use local clock order, and ties favor higher priority', () => {
  const entries = directoryTasks([
    task('date only', today),
    task('late', today + 'T15:00:00'),
    task('early', today + 'T09:00:00'),
    task('priority', today + 'T09:00:00', { priority: 'high' }),
    task('legacy', '12/24/2026', { matterId: 'second' }),
  ], today);
  assert.equal(entries.get('first').task.id, 'priority');
  assert.equal(entries.get('first').time, new Date(2026, 11, 26, 9).getTime());
  assert.equal(entries.get('second').day, '2026-12-24');
  assert.equal(entries.get('second').time, undefined);
});

test('a timestamp with an offset is an instant, while a missing date never invents a due time', () => {
  const stamp = '2026-12-27T02:00:00Z';
  const entries = directoryTasks([
    task('call', stamp), task('untimed', 'No due date', { matterId: 'second' }),
  ], today);
  assert.equal(entries.get('first').time, Date.parse(stamp));
  assert.equal(entries.get('first').day, new Date(stamp).getDate() === 26 ? today : '2026-12-27');
  assert.equal(entries.get('second').time, undefined);
  assert.equal(entries.get('second').day, undefined);
});
