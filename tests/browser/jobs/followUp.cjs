'use strict';

// Job 4. Exercise the real attempt and task controls on the isolated two-user
// fixture. Never use a phone link or send a message.
module.exports = async function followUp({ page, other, db, calls, assert, scenario, job, capture, advance }) {
  const { input, expected } = job;
  const before = structuredClone(db);
  const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' });
  const display = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {
    timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
  });
  const writes = () => calls.filter(call => ['POST', 'PATCH', 'DELETE', 'PUT'].includes(call.method));
  const brief = page.locator('.daily-brief');
  const person = brief.locator('.brief-row').filter({ hasText: input.client });
  const plan = person.getByRole('region', { name: 'Before the call' });
  const detail = person.locator('.brief-detail');
  const recorded = label => detail.locator('dl > div').filter({ hasText: label }).locator('dd');
  const tasks = () => db.tasks.filter(task => task.title === input.taskTitle);

  async function openPlan(retry) {
    await button(brief, /^Client calls/).click();
    if (retry) await button(brief, /^Not reached/).click();
    await brief.getByLabel('Search brief').fill(input.client);
    assert.equal(await person.count(), 1);
    assert.equal(await person.locator('a[href^="tel:"]').count(), 0);
    await person.locator('.brief-line').click();
    await plan.waitFor({ state: 'visible' });
    assert.equal(await person.locator('a[href^="tel:"]').count(), 0);
    const original = plan.locator('blockquote').filter({ hasText: expected.promise });
    assert((await original.innerText()).includes(expected.preference));
    assert.equal((await original.locator('mark').allTextContents()).join('').trim(),expected.preference);
    assert.equal(await recorded('Last conversation').innerText(), display(expected.lastReached));
    const fileNote = plan.locator('blockquote').filter({ hasText: expected.provider });
    const text = await fileNote.innerText();
    assert(text.includes('confirmed a missed visit on ' + expected.missedDay));
    assert(text.includes('visit on ' + expected.nextVisitDay + ' is still scheduled'));
    const scheduled = await person.locator('.brief-care').innerText();
    assert(scheduled.includes('Next visit scheduled'));
    assert(scheduled.includes(display(expected.nextVisitDay)));
    const pending = plan.locator('.call-wait').filter({ hasText: expected.provider });
    assert.equal(await pending.locator('strong').innerText(), expected.missing);
    assert(await plan.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await plan.scrollIntoViewIfNeeded();
  }

  await openPlan(false);
  await capture('contact-preference-promise-and-visit');
  assert.equal(writes().length, 0);
  await advance(input.attemptAt);
  assert.equal(await page.evaluate(() => new Date().toISOString()), new Date(input.attemptAt).toISOString());
  // The simulated 16:15 call went unanswered. Record only that attempt.
  const kind = detail.getByLabel('Activity to record');
  await kind.selectOption('attempted');
  assert.equal(await detail.getByLabel('Actual date').inputValue(), expected.attemptDay);
  await button(detail, 'Log activity').click();
  await brief.locator('.brief-notice').filter({ hasText: 'Saved to activity' }).waitFor();
  assert.equal(await recorded('Last attempt').innerText(), display(expected.attemptDay));
  assert.equal(await recorded('Last conversation').innerText(), display(expected.lastReached));
  assert.equal(writes().length, 1);
  await detail.scrollIntoViewIfNeeded();
  await capture('attempt-without-conversation');

  await button(plan, 'Add team follow-up').click();
  const form = page.getByRole('dialog', { name: 'New task', exact: true });
  assert.equal(await form.getByLabel('Task matter').inputValue(), input.matterId);
  await form.getByLabel('Next action').fill(input.taskTitle);
  await form.getByLabel('Task owner').selectOption(input.owner);
  await form.getByLabel('Task due date').fill(input.dueDay);
  await capture('attendance-task-review');
  await button(form, 'Add Task').click();
  await form.waitFor({ state: 'hidden' });
  await plan.locator('.call-work').filter({ hasText: input.taskTitle }).waitFor();
  assert.equal(tasks().length, 1);
  const [task] = tasks();
  assert.equal(task.owner, input.owner);
  assert.equal(task.status, 'open');
  assert.equal(task.matter_id, input.matterId);
  assert.equal(Date.parse(task.due_at), Date.parse(scenario.stamp(3, 9)));

  await Promise.all([page, other].map(p => p.reload({ waitUntil: 'networkidle' })));
  await openPlan(true);
  assert.equal(await recorded('Last attempt').innerText(), display(expected.attemptDay));
  const saved = plan.locator('.call-work').filter({ hasText: input.taskTitle });
  assert((await saved.innerText()).includes(input.owner));
  assert.equal(await saved.locator('time').getAttribute('datetime'), input.dueDay);
  await capture('saved-attempt-and-open-bill');

  await button(other, 'Search workspace').click();
  const search = other.getByRole('dialog', { name: 'Search workspace' });
  await search.getByRole('combobox').fill(input.client);
  await search.getByRole('option').filter({ hasText: input.client }).first().click();
  assert.equal(await other.locator('#matter-workspace-title').innerText(), input.client);
  assert.equal(await other.locator('.call-plan').count(), 0);
  const handoff = other.getByRole('region', { name: 'Case handoff' });
  const assigned = button(handoff, 'Open task ' + input.taskTitle);
  assert((await assigned.innerText()).includes(input.owner));
  assert.equal(await assigned.locator('time').getAttribute('datetime'), input.dueDay);
  assert.match(await assigned.innerText(), /9:00\s*AM/);
  assert((await handoff.locator('.handoff-requests').innerText()).includes(expected.missing));
  await assigned.scrollIntoViewIfNeeded();
  await capture('staff-attendance-task', other);

  assert.deepEqual(writes().map(c => [c.method, c.table]), [['POST', 'activity_log'], ['POST', 'tasks']]);
  const [attempt] = db.activity_log;
  assert.equal(attempt.matter_id, input.matterId);
  assert.equal(attempt.summary, 'Client contact attempted · ' + expected.attemptDay);
  assert.equal(Date.parse(attempt.created_at), Date.parse(input.attemptAt));
  assert.deepEqual(db.activity_log.slice(1), before.activity_log);
  assert.deepEqual(db.waiting_items, before.waiting_items);
  assert.deepEqual(db.matter_milestones, before.matter_milestones);
  assert.deepEqual(db.events, before.events);
  assert.deepEqual(db.tasks.slice(1), before.tasks);
};
