'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RowWrites } = require('../lib/row-writes');

function setup(listener) {
  const calls = [];
  const views = [];
  const queue = new RowWrites(
    (id, patch) => new Promise((resolve, reject) => {
      calls.push({ id, patch, accept: resolve, fail: () => reject(Error('No receipt')) });
    }),
    (pending, failed) => {
      views.push({ pending, failed });
      listener?.(queue, pending, failed);
    },
  );
  return { queue, calls, views };
}

test('rapid typing shares one result and coalesces only the waiting edits', async () => {
  const { queue, calls, views } = setup();
  const text = 'Check the updated invoice and record the next step.';
  const first = queue.save('file-a', { nextAction: text[0], stage: 'Demand' });
  let settled = false;
  first.then(() => { settled = true; });
  for (let i = 2; i <= text.length; i++) {
    assert.equal(queue.save('file-a', { nextAction: text.slice(0, i) }), first);
  }
  queue.save('file-a', { owner: 'Doug' });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].patch, { nextAction: 'C', stage: 'Demand' });
  assert.equal(queue.pending('file-a'), true);
  calls[0].accept();
  await Promise.resolve();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].patch, { nextAction: text, owner: 'Doug' });
  assert.equal(settled, false);
  queue.save('file-a', { owner: 'Garrick' });
  const last = queue.save('file-a', { nextAction: '' });
  calls[1].accept();
  await Promise.resolve();
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2].patch, { owner: 'Garrick', nextAction: '' });
  assert.equal(settled, false);
  assert.deepEqual(views, [{ pending: ['file-a'], failed: [] }]);
  calls[2].accept();
  assert.deepEqual(await Promise.all([first, last]), [true, true]);
  assert.equal(queue.pending(), false);
  assert.deepEqual(views.at(-1), { pending: [], failed: [] });
});

test('a failed milestone save retains clears, dates, false flags and edits made after failure', async () => {
  const { queue, calls, views } = setup();
  const start = queue.save('file-a', {
    recordsFirstOrderedAt: '2027-05-01', medicalBillsComplete: true, medicalBillsCompleteAt: '2027-05-06',
  });
  const clear = queue.save('file-a', { medicalBillsComplete: false, medicalBillsCompleteAt: '' });
  queue.save('file-a', { trialDate: '2027-09-12', recordsReceivedAt: undefined });
  calls[0].fail();
  assert.deepEqual(await Promise.all([start, clear]), [false, false]);
  assert.deepEqual(views.at(-1), { pending: [], failed: ['file-a'] });
  assert.equal(queue.pending(), true);
  assert.equal(queue.pending('file-a'), true);
  assert.equal(await queue.save('file-a', { trialDate: '2027-09-20' }), false);
  assert.equal(calls.length, 1);
  const retry = queue.retry('file-a');
  assert.deepEqual(views.at(-1), { pending: ['file-a'], failed: [] });
  assert.equal(await queue.retry('file-a'), false);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].patch, {
    recordsFirstOrderedAt: '2027-05-01', medicalBillsComplete: false, medicalBillsCompleteAt: '',
    trialDate: '2027-09-20', recordsReceivedAt: undefined,
  });
  const update = queue.save('file-a', { trialDate: '', medicalRecordsComplete: true });
  calls[1].accept();
  await Promise.resolve();
  assert.deepEqual(calls[2].patch, { trialDate: '', medicalRecordsComplete: true });
  calls[2].accept();
  assert.deepEqual(await Promise.all([retry, update]), [true, true]);
  assert.equal(queue.pending(), false);
  assert.equal(await queue.retry('file-a'), false);
});

test('a later failure retries only unconfirmed fields and never replays an acknowledged patch', async () => {
  const { queue, calls } = setup();
  const result = queue.save('file-a', { status: 'Open' });
  queue.save('file-a', { owner: 'Doug' });
  calls[0].accept();
  await Promise.resolve();
  queue.save('file-a', { nextAction: 'Check invoice' });
  calls[1].fail();
  assert.equal(await result, false);
  const retry = queue.retry('file-a');
  assert.deepEqual(calls[2].patch, { owner: 'Doug', nextAction: 'Check invoice' });
  queue.save('file-a', { nextAction: 'Check receipt' });
  calls[2].fail();
  assert.equal(await retry, false);
  assert.equal(calls.length, 3);
  const secondRetry = queue.retry('file-a');
  assert.deepEqual(calls[3].patch, { owner: 'Doug', nextAction: 'Check receipt' });
  calls[3].accept();
  assert.equal(await secondRetry, true);
});

test('different files persist concurrently and recover independently in reverse response order', async () => {
  const { queue, calls, views } = setup();
  const a = queue.save('file-a', { blocker: 'Invoice' });
  const b = queue.save('file-b', { blocker: 'Receipt' });
  assert.deepEqual(calls.map(c => c.id), ['file-a', 'file-b']);
  assert.deepEqual(views.at(-1), { pending: ['file-a', 'file-b'], failed: [] });
  calls[1].fail();
  assert.equal(await b, false);
  assert.deepEqual(views.at(-1), { pending: ['file-a'], failed: ['file-b'] });
  assert.equal(await queue.save('file-b', { blocker: '' }), false);
  queue.save('file-a', { blocker: 'Statement' });
  calls[0].accept();
  await Promise.resolve();
  assert.equal(calls[2].id, 'file-a');
  assert.deepEqual(calls[2].patch, { blocker: 'Statement' });
  calls[2].accept();
  assert.equal(await a, true);
  assert.equal(queue.pending('file-a'), false);
  assert.equal(queue.pending('file-b'), true);
  assert.deepEqual(views.at(-1), { pending: [], failed: ['file-b'] });
  const recovered = queue.retry('file-b');
  assert.equal(calls[3].id, 'file-b');
  assert.deepEqual(calls[3].patch, { blocker: '' });
  calls[3].accept();
  assert.equal(await recovered, true);
  assert.equal(queue.pending(), false);
});

test('strict-mode cleanup suppresses late success and failure, including unsent edits', async () => {
  const old = setup();
  const a = old.queue.save('file-a', { status: 'First' });
  const b = old.queue.save('file-b', { status: 'Second' });
  const c = old.queue.save('file-c', { status: 'Third' });
  old.queue.save('file-a', { status: 'Unsent' });
  old.calls[2].fail();
  assert.equal(await c, false);
  const count = old.views.length;
  old.queue.invalidate();
  old.queue.invalidate();
  assert.deepEqual(await Promise.all([a, b]), [false, false]);
  assert.equal(await old.queue.save('file-a', { status: 'Old session' }), false);
  assert.equal(await old.queue.retry('file-c'), false);
  const fresh = setup();
  const current = fresh.queue.save('file-a', { status: 'New session' });
  old.calls[0].accept();
  old.calls[1].fail();
  await Promise.resolve();
  assert.equal(old.calls.length, 3);
  assert.equal(old.views.length, count);
  assert.equal(old.queue.pending(), false);
  assert.equal(fresh.queue.pending('file-a'), true);
  fresh.calls[0].accept();
  assert.equal(await current, true);
});

test('patches and state snapshots remain independent of caller and writer mutations', async () => {
  const { queue, calls, views } = setup();
  const patch = { nextAction: 'First' };
  const result = queue.save('file-a', patch);
  patch.nextAction = 'Discarded';
  assert.equal(calls[0].patch.nextAction, 'First');
  calls[0].patch.nextAction = 'Mutated by writer';
  const next = { archived: false };
  queue.save('file-a', next);
  next.archived = true;
  calls[0].fail();
  assert.equal(await result, false);
  views.at(-1).failed.length = 0;
  assert.equal(queue.pending('file-a'), true);
  const retry = queue.retry('file-a');
  assert.deepEqual(calls[1].patch, { nextAction: 'First', archived: false });
  calls[1].accept();
  assert.equal(await retry, true);
});

test('a subscriber edit during the idle transition prevents an early success', async () => {
  let edited = false;
  const { queue, calls } = setup((writer, pending, failed) => {
    if (!edited && !pending.length && !failed.length) {
      edited = true;
      writer.save('file-a', { blocker: 'Updated' });
    }
  });
  const first = queue.save('file-a', { blocker: 'First' });
  calls[0].accept();
  await Promise.resolve();
  assert.deepEqual(calls[1].patch, { blocker: 'Updated' });
  calls[1].fail();
  assert.equal(await first, false);
  assert.equal(queue.pending('file-a'), true);
});

test('synchronous errors pause saves and empty inputs do not issue a request', async () => {
  let count = 0;
  const queue = new RowWrites(() => {
    if (++count === 1) throw Error('Unavailable');
    return Promise.resolve();
  }, () => {});
  assert.equal(await queue.save(' ', { archived: true }), false);
  assert.equal(await queue.save('file-a', {}), false);
  assert.equal(await queue.retry('unknown'), false);
  assert.equal(count, 0);
  assert.equal(await queue.save('file-a', { archived: true }), false);
  assert.equal(queue.pending('file-a'), true);
  assert.equal(await queue.retry('file-a'), true);
  assert.equal(count, 2);
  assert.equal(queue.pending(), false);
});
