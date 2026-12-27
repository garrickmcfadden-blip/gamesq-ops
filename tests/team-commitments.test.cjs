'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeScenario, toWorkspace, SEEDS } = require('./scenarios/seeds.cjs');
const { compareTeamTasks, sameTeamTasks } = require('../lib/team-commitments');

function fixture(seed = 'A') {
  const scenario = makeScenario(seed);
  const { tasks, matters } = toWorkspace(scenario.db);
  tasks.sort((a, b) => a.id.localeCompare(b.id));
  return { ...scenario, tasks, files: new Set(matters.map(m => m.id)) };
}

for (const seed of SEEDS) {
  test(seed + ' · a completed callback, reassignment, reopening and new task are distinct', () => {
    const { tasks, files, uid } = fixture(seed);
    const previous = Object.freeze(tasks.map(Object.freeze));
    const saved = structuredClone(previous);
    saved[0].status = 'done';
    saved[1].owner = 'New owner';
    saved[3].status = 'waiting';
    saved.push({ ...saved[8], id: uid(890) });
    const review = compareTeamTasks(previous, saved.slice().reverse(), files);
    assert.equal(review.issue, undefined);
    assert.deepEqual(review.changes, [
      { kind: 'Completed', before: previous[0], after: saved[0] },
      { kind: 'Changed', before: previous[1], after: saved[1] },
      { kind: 'Reopened', before: previous[3], after: saved[3] },
      { kind: 'New', after: saved.at(-1) },
    ]);
    assert.equal(previous[0].status, 'open');
    assert.equal(sameTeamTasks(previous, saved), false);
  });
}

test('timestamps compare as absolute instants including microseconds, not date strings or minutes', () => {
  const { tasks: [task], files } = fixture();
  const a = { ...task, due: '2028-02-29T23:05:00.654321-07:00' };
  const b = { ...task, due: '2028-03-01 06:05:00.654321+00' };
  assert.equal(compareTeamTasks([a], [b], files).changes.length, 0);
  assert.equal(sameTeamTasks([a], [b]), true);
  for (const due of ['2028-03-01T06:05:00.654322Z', '2028-02-29T23:05:00.654321-08:00',
    '2028-02-29T23:06:00.654321-07:00', 'No due date']) {
    const after = { ...task, due };
    assert.deepEqual(compareTeamTasks([a], [after], files).changes, [{ kind: 'Changed', before: a, after }]);
    assert.equal(sameTeamTasks([a], [after]), false);
  }
});

test('an approved list must match every task on the second read, including closed and undated work', () => {
  const { tasks, files, uid } = fixture();
  const reviewed = structuredClone(tasks);
  reviewed[0].status = 'done';
  assert.equal(sameTeamTasks(reviewed, reviewed.slice().reverse()), true);
  for (const patch of [{ title: 'Correction' }, { matterId: uid(2) }, { owner: 'Doug' },
    { priority: 'low' }, { status: 'waiting' }, { due: 'No due date' }]) {
    const actual = structuredClone(reviewed);
    Object.assign(actual[0], patch);
    assert.equal(sameTeamTasks(reviewed, actual), false, JSON.stringify(patch));
    assert.equal(compareTeamTasks(reviewed, actual, files).changes.length, 1);
  }
  const edited = structuredClone(reviewed);
  edited[8].title += ' later edit';
  assert.equal(sameTeamTasks(reviewed, edited), false);
  assert.equal(sameTeamTasks(reviewed, reviewed.slice(1)), false);
  assert.equal(sameTeamTasks(reviewed, [...reviewed, { ...reviewed[1], id: uid(900) }]), false);
});

test('lost access and unavailable files cannot be applied as task updates', () => {
  const { tasks, uid, files } = fixture();
  for (const saved of [[], tasks.slice(1), [...tasks.slice(1), { ...tasks[0], id: uid(901) }]]) {
    const review = compareTeamTasks(tasks, saved, files);
    assert.equal(review.issue, 'missing');
    assert.deepEqual(review.changes[0], { kind: 'Missing', before: tasks[0] });
  }
  const unrelated = { ...tasks[1], id: uid(902), matterId: uid(903) };
  assert.equal(compareTeamTasks(tasks, [...tasks, unrelated], files).issue, 'unknown-file');
  assert.equal(compareTeamTasks([unrelated], [unrelated], files).issue, 'unknown-file');
});

test('malformed fields or duplicate rows never pass as matches even if repeated across reads', () => {
  const { tasks: [task], files } = fixture();
  const invalid = [{ id: '' }, { matterId: null }, { title: '  ' }, { owner: null }, { status: 'archived' },
    { priority: 'urgent' }, { due: '2028-02-29' }, { due: '2028-02-29T17:00:00' },
    { due: '2028-02-30T17:00:00Z' }, { due: '2028-02-28T25:00:00Z' }, { due: '' }, { due: null }];
  for (const rows of [[task, task], [null], ...invalid.map(patch => [{ ...task, ...patch }])]) {
    for (const [a, b] of [[[], rows], [rows, []], [rows, rows]]) {
      assert.throws(() => compareTeamTasks(a, b, files), error => !error.message.includes(task.title));
      assert.throws(() => sameTeamTasks(a, b));
    }
  }
});
