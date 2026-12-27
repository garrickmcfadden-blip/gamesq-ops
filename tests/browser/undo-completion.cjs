'use strict';

// Two independent, synthetic sessions share only the intercepted fixture.
const {run} = require('./smoke.cjs');
const {makeScenario} = require('../scenarios/seeds.cjs');
const button = (root, name) => root.getByRole('button', {name, exact:typeof name === 'string'});
const receipt = page => page.getByRole('status', {name:'Task completed', exact:true});
const filters = call => new URLSearchParams(call.query);

async function rehearsal(seed, width) {
  const scenario = makeScenario(seed);
  // Put the in-progress task well below the first screen on Past due.
  // An inline receipt at the top of the file must not pass by auto-scrolling.
  for (let i = 0; i < 16; i++) {
    scenario.db.tasks.push({
      ...scenario.db.tasks[0], id:scenario.uid(1200 + i), title:'Older sample follow-up ' + i,
      due_at:scenario.stamp(-10 - i, 9),
    });
  }
  const original = structuredClone(scenario.db);
  const {input, expected} = scenario.jobs.triage;
  const callback = original.tasks.find(t => t.id === input.callbackId);
  const started = original.tasks.find(t => t.status === 'in_progress');
  const client = task => original.matters.find(m => m.id === task.matter_id).client_name;
  const today = page => button(page.getByRole('region', {name:'Team commitments'}),
    'Mark done · ' + callback.title + ' for ' + client(callback));
  const overdue = page => button(page.locator('.desk-meeting[data-entry="task-' + started.id + '"]'),
    'Mark done · ' + started.title);
  const agenda = async page => {
    await button(page.locator('.workspace-navigation'), 'Agenda').click();
    await button(page.locator('.desk-agenda'), /^Past due/).click();
    await overdue(page).waitFor();
  };

  await run(async ({page, other, db, calls, assert}) => {
    assert.equal(callback.status, 'open');
    assert(expected.overdue.some(item => item.id === started.id));
    const taskIn = (data, task) => data.tasks.find(row => row.id === task.id);
    const writes = from => calls.slice(from).filter(call => call.method !== 'GET');

    function guardedChange(from, task, before, after) {
      const changes = writes(from);
      assert.equal(changes.length, 1, 'One task status change and no other writes');
      const [patch] = changes;
      assert.equal(patch.table, 'tasks');
      assert.equal(patch.method, 'PATCH');
      assert.deepEqual(patch.payload, {status:after});
      const query = filters(patch);
      for (const key of ['id', 'matter_id', 'owner', 'priority', 'due_at']) {
        assert.equal(query.get(key), 'eq.' + task[key], 'Guard ' + key);
      }
      assert.equal(query.get('status'), 'eq.' + before);
      const sameTask = calls.slice(from).filter(c => c.table === 'tasks' && filters(c).get('id') === query.get('id'));
      assert.deepEqual(sameTask.map(c => c.method), ['GET', 'PATCH', 'GET'], 'Verify before and after changing status');
    }

    async function complete(actor, target, task) {
      const from = calls.length;
      await target.click();
      const notice = receipt(actor);
      await notice.waitFor();
      await notice.getByText(task.title, {exact:true}).waitFor();
      assert((await notice.textContent()).includes(client(task)), 'Identify the exact client');
      assert.equal(await receipt(actor === page ? other : page).count(), 0, 'Only the initiating tab can undo');
      const undo = button(notice, 'Undo task completion');
      assert.equal((await undo.textContent()).trim(), 'Undo');
      assert(await undo.isEnabled());
      // Playwright's click() scrolls offscreen controls into view. Check
      // actual bounds and hit testing before any action on the receipt.
      const geometry = await undo.evaluate(async element => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const {left, right, top, bottom} = element.getBoundingClientRect();
        const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
        return {
          left, right, top, bottom, width:innerWidth, height:innerHeight,
          inView:left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight,
          reachable:element.contains(hit) && getComputedStyle(element).opacity !== '0',
        };
      });
      assert(geometry.inView && geometry.reachable, 'Undo must be visible and unobstructed before scrolling ' + JSON.stringify(geometry));
      assert(await actor.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await target.waitFor({state:'detached'});
      guardedChange(from, task, task.status, 'done');
      const completed = structuredClone(original);
      taskIn(completed, task).status = 'done';
      assert.deepEqual(db, completed, 'Only this task should change, including on the client activity timeline');
      return undo;
    }

    async function restore(actor, target, task) {
      const undo = await complete(actor, target, task);
      const from = calls.length;
      await undo.click();
      await receipt(actor).waitFor({state:'hidden'});
      await target.waitFor();
      guardedChange(from, task, 'done', task.status);
      assert.deepEqual(db, original, 'Restore the exact prior status, events, notes, calls and all unrelated records');
    }

    await restore(page, today(page), callback);
    await agenda(other);
    await restore(other, overdue(other), started);

    await Promise.all([page, other].map(async actor => {
      await actor.reload({waitUntil:'networkidle'});
      await today(actor).waitFor();
      assert.equal(await receipt(actor).count(), 0, 'No completion action survives a reload');
      await agenda(actor);
    }));
    assert.deepEqual(db, original);
    assert.equal(writes(0).length, 4, 'Neither account should replay a change on reload');

    const undo = await complete(page, overdue(page), started);
    const row = taskIn(db, started);
    row.due_at = scenario.stamp(3, 11);
    row.owner = row.owner === 'Garrick' ? 'Doug' : 'Garrick';
    const concurrent = structuredClone(db);
    const from = calls.length;
    // Watch newly rendered messages only. The preceding completion has its
    // own genuine success message, which may still be on screen.
    await page.evaluate(() => {
      window.undoSuccess = false;
      new MutationObserver(records => {
        for (const record of records) {
          const changed = record.type === 'characterData' ? [record.target] : record.addedNodes;
          for (const node of changed) {
            if (/task save verified|task (restored|reopened)|completion undone/i.test(node.textContent)) window.undoSuccess = true;
          }
        }
      }).observe(document.body, {subtree:true, childList:true, characterData:true});
    });
    await undo.click();
    await page.getByRole('status', {name:'Task save status'}).getByText(/No status change was made/i).waitFor();
    await receipt(page).waitFor({state:'hidden'});
    assert.equal(await page.evaluate(() => window.undoSuccess), false, 'A stale undo cannot claim success');
    assert(calls.slice(from).some(c => c.table === 'tasks' && c.method === 'GET' && filters(c).get('id') === 'eq.' + started.id));
    assert.deepEqual(writes(from), [], 'A stale undo cannot issue another PATCH');
    assert.deepEqual(db, concurrent, 'Preserve the new assignment, due time and completed state');
    assert.equal(await overdue(page).count(), 0);
    console.log('PASS', width, 'Today and Agenda undo, exact prior status, reload in both roles and stale undo protection');
  }, {db:scenario.db, now:scenario.now, team:true, context:{viewport:{width, height:width < 500 ? 844 : 1024}}});
}

(async () => {
  await rehearsal('A', 1440);
  await rehearsal('B', 390);
})().catch(error => { console.error(error); process.exitCode = 1; });
