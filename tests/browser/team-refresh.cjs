'use strict';

// Separate synthetic accounts share the intercepted database. Exercise the
// actual task editor and save path without reloading either user's workspace.
const { run } = require('./smoke.cjs');
const { makeScenario } = require('../scenarios/seeds.cjs');
const button = (root, name) => root.getByRole('button', { name, exact: true });
const panel = p => p.getByRole('region', { name: 'Team task check', exact: true });
const queue = p => p.getByRole('region', { name: 'Team commitments', exact: true });
const shown = locator => locator.waitFor({ state: 'visible' });

async function rehearsal(seed, width) {
  const scenario = makeScenario(seed);
  const { input } = scenario.jobs.triage;
  const draft = scenario.jobs.resume.input;
  let release, unavailable = false;
  const patch = new Promise(resolve => { release = resolve; });
  const intercept = async ({ call, reply }) => {
    if (call.table !== 'tasks') return;
    if (call.method === 'PATCH') await patch;
    if (unavailable && call.method === 'GET') {
      await reply({ message: 'Synthetic task access interruption' }, 403);
      return true;
    }
  };
  await run(async ({ page, other, db, calls, assert }) => {
    const callback = queue(other).getByText(input.callbackTitle, { exact: true });
    const review = panel(other);
    const apply = button(review, 'Apply updated tasks');
    const check = button(review, 'Refresh tasks');
    const task = db.tasks.find(t => t.id === input.callbackId);
    const before = structuredClone(db);
    const broadReads = () => calls.filter(c => c.table === 'tasks' && c.method === 'GET' &&
      !new URLSearchParams(c.query).has('id'));
    await shown(callback);
    await shown(check);
    assert.equal(broadReads().length, 2, 'Only the two initial workspace reads');

    await button(other, 'New task').click();
    const dialog = other.getByRole('dialog', { name: 'New task' });
    await dialog.getByLabel('Task matter').selectOption(draft.otherMatterId);
    await dialog.getByLabel('Next action').fill('Unsaved return call');
    await dialog.getByLabel('Task owner').selectOption('Doug');
    await dialog.getByLabel('Task due date').fill(scenario.date(2));
    await button(dialog, 'Close task').click();

    try {
      await button(queue(page), 'Mark done · ' + input.callbackTitle + ' for ' + input.client).click();
      await shown(panel(page).getByText(/Check paused/));
      assert(await button(panel(page), 'Refresh tasks').isDisabled());
    } finally { release(); }
    await shown(page.getByText('Task save verified.', { exact: true }));
    assert.equal(task.status, 'done');
    await shown(callback);
    const priorReads = broadReads().length;
    await other.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    await shown(review.getByText('Completed', { exact: true }));
    assert.equal(broadReads().length, priorReads + 1);
    const details = await review.innerText();
    assert(details.includes(input.client));
    assert.equal(details.split(input.callbackTitle).length, 2, 'Show a status-only change once');
    assert.match(details, /This tab\s+Open\s+·\s+Team\s+Done/);
    await shown(callback);
    assert(await other.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    // A newer change on the server invalidates the first approval.
    task.owner = 'Doug';
    await apply.click();
    await shown(review.getByText(/Tasks changed again/));
    await shown(callback);
    assert((await review.innerText()).includes('Doug'));
    await apply.click();
    await shown(review.getByText(/Tasks updated at/));
    await callback.waitFor({ state: 'detached' });
    assert.equal(broadReads().length, priorReads + 3);
    await button(other, 'New task').click();
    assert.equal(await dialog.getByLabel('Task matter').inputValue(), draft.otherMatterId);
    assert.equal(await dialog.getByLabel('Next action').inputValue(), 'Unsaved return call');
    assert.equal(await dialog.getByLabel('Task owner').inputValue(), 'Doug');
    assert.equal(await dialog.getByLabel('Task due date').inputValue(), scenario.date(2));
    await button(dialog, 'Close task').click();

    unavailable = true;
    await check.click();
    await shown(review.getByText('Could not verify team tasks'));
    assert.equal(await apply.count(), 0);
    unavailable = false;
    const saved = db.tasks;
    db.tasks = saved.filter(t => t.id !== task.id);
    await check.click();
    await shown(review.getByText('Missing', { exact: true }));
    assert.equal(await apply.count(), 0);
    db.tasks = saved;
    await check.click();
    await shown(review.getByText(/Tasks matched at/));
    assert.deepEqual(calls.filter(c => c.method !== 'GET').map(c => [c.table, c.method]), [['tasks', 'PATCH']]);
    Object.assign(before.tasks.find(t => t.id === task.id), { owner: 'Doug', status: 'done' });
    assert.deepEqual(db, before);
    console.log('PASS', seed, width, 'two-user task review, guarded apply, draft preservation and access failure');
  }, { db: scenario.db, now: scenario.now, team: true, intercept, context: { viewport: { width, height: 900 } } });
}

(async () => {
  for (const seed of ['A', 'B']) for (const width of [1440, 390]) await rehearsal(seed, width);
})().catch(error => { console.error(error); process.exitCode = 1; });
