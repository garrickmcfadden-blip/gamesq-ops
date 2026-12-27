'use strict';

// The two signed-in profiles use only the local synthetic smoke fixture.
const { run, fixture, uid, date } = require('./smoke.cjs');
const button = (root, name) => root.getByRole('button', {name, exact:typeof name === 'string'});
const group = (page, task) => page.locator('#workspace-task-' + task.id);
const writes = calls => calls.filter(c => c.method !== 'GET');

async function openTasks(page) {
  await button(page.locator('.workspace-navigation'), 'Case file').click();
  await button(page.locator('.workspace-matter-nav'), /^Tasks/).click();
}

async function verify(width) {
  const db = fixture();
  const complete = db.tasks.find(row => row.matter_id === db.matters[0].id);
  const both = {...complete, id:uid(640), owner:'Unassigned', due_at:null, title:'Confirm follow-up', status:'waiting'};
  const missingDate = {...both, id:uid(641), owner:'Doug', title:'Request updated bill'};
  const missingOwner = {...complete, id:uid(642), owner:'Front office', title:'Review bill', status:'in_progress'};
  const conflict = {...missingDate, id:uid(643), title:'Check for new records'};
  const lost = {...both, id:uid(644), title:'Review expenses'};
  db.tasks.push(both, missingDate, missingOwner, conflict, lost);
  const expected = structuredClone(db);
  const expectedTask = task => expected.tasks.find(row => row.id === task.id);
  const intercept = async ({call, reply}) => {
    if (call.table !== 'tasks' || call.method !== 'PATCH') return;
    const id = new URLSearchParams(call.query).get('id');
    if (id === 'eq.' + conflict.id) conflict.due_at = complete.due_at;
    if (id === 'eq.' + lost.id) {
      Object.assign(lost, call.payload);
      await reply({message:'Missing receipt'}, 503);
      return true;
    }
  };
  await run(async ({page, other, calls, assert}) => {
    await openTasks(other);
    await group(other, both).waitFor();
    assert.equal(await other.locator('.task-plan-open').count(), 0, 'Only Garrick has this control');
    await openTasks(page);
    await group(page, both).waitFor();
    assert.equal(await group(page, complete).locator('.task-plan-open').count(), 0);
    const dialog = page.locator('dialog.task-plan-dialog');
    const review = button(dialog, 'Review changes');
    const save = button(dialog, 'Save changes');
    const owner = dialog.getByRole('combobox');
    const day = dialog.getByLabel('Due date', {exact:true});
    const time = dialog.getByLabel('Due time', {exact:true});
    const open = async task => {
      await group(page, task).locator('.task-plan-open').click();
      await dialog.waitFor();
      assert((await dialog.innerText()).includes(task.title));
      assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    };

    async function confirm(task, patch) {
      const before = {...task};
      const start = calls.length;
      await save.click();
      await dialog.waitFor({state:'detached'});
      const changes = writes(calls.slice(start));
      assert.equal(changes.length, 1);
      const [call] = changes;
      assert.equal(call.table, 'tasks');
      assert.equal(call.method, 'PATCH');
      assert.deepEqual(call.payload, patch);
      const params = new URLSearchParams(call.query);
      for (const field of ['id', 'matter_id', 'priority', 'status', 'owner', 'due_at']) {
        assert.equal(params.get(field), before[field] === null ? 'is.null' : 'eq.' + before[field]);
      }
      assert(!params.has('title'));
      assert.deepEqual(calls.slice(start).filter(c => c.table === 'tasks' &&
        new URLSearchParams(c.query).get('id') === 'eq.' + task.id).map(c => c.method), ['GET', 'PATCH', 'GET']);
      Object.assign(expectedTask(task), patch);
      assert.deepEqual(db, expected);
      assert.equal(await group(page, task).locator('.task-plan-open').count(), 0);
    }

    await open(both);
    assert.equal(await owner.inputValue(), '');
    assert.equal(await day.inputValue(), '');
    assert.equal(await time.inputValue(), '09:00');
    assert((await dialog.innerText()).includes('America/Phoenix'));
    await day.fill(date(2));
    assert(await review.isDisabled());
    await owner.selectOption('Doug');
    await time.fill('10:45');
    await review.click();
    assert((await dialog.innerText()).includes('10:45 AM'));
    await button(dialog, 'Back').click();
    assert.equal(await time.inputValue(), '10:45');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    assert.deepEqual(writes(calls), []);
    await open(both);
    await owner.selectOption('Doug');
    await day.fill(date(2));
    await time.fill('10:45');
    await review.click();
    assert.deepEqual(writes(calls), []);
    await confirm(both, {owner:'Doug', due_at:date(2) + 'T17:45:00.000Z'});

    await open(missingOwner);
    assert.equal(await dialog.locator('input').count(), 0);
    await owner.selectOption('Garrick');
    await review.click();
    await confirm(missingOwner, {owner:'Garrick'});

    await open(missingDate);
    assert.equal(await owner.count(), 0);
    await day.fill(date(3));
    await review.click();
    await confirm(missingDate, {due_at:date(3) + 'T16:00:00.000Z'});

    await open(conflict);
    await day.fill(date(4));
    await review.click();
    await save.click();
    await dialog.getByRole('alert').filter({hasText:/No owner or date change was made/}).waitFor();
    await button(dialog, 'Close').click();
    expectedTask(conflict).due_at = complete.due_at;
    assert.deepEqual(db, expected, 'Keep the concurrent date');

    await open(lost);
    await owner.selectOption('Doug');
    await day.fill(date(5));
    await review.click();
    await save.click();
    await button(dialog, 'Read task again').waitFor();
    Object.assign(expectedTask(lost), {owner:'Doug', due_at:date(5) + 'T16:00:00.000Z'});
    assert.deepEqual(db, expected);
    const start = calls.length;
    await page.reload({waitUntil:'networkidle'});
    const banner = page.getByRole('status', {name:'Task save status'});
    await button(banner, 'Read task again').click();
    await banner.waitFor({state:'detached'});
    assert.deepEqual(writes(calls.slice(start)), [], 'Recovery only reads');
    assert.equal(writes(calls).length, 5);
    assert.deepEqual(db, expected);
    console.log('PASS', width, 'Garrick-only owner and date repair, stale task and interrupted receipt');
  }, {db, team:true, intercept, context:{viewport:{width, height:width < 500 ? 844 : 960}}});
}

(async () => {
  for (const width of [1440, 390]) await verify(width);
})().catch(error => { console.error(error); process.exitCode = 1; });
