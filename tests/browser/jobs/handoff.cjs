'use strict';

// The runner supplies fresh Doug and Garrick pages for each seed and viewport.
// Look up the file by claim alone. Use IDs only for verification after navigation.
module.exports = async function handoff({ page, db, calls, assert, scenario, job, capture, other }) {
  const { input, expected } = job;
  const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' });
  const shown = locator => locator.waitFor({ state: 'visible' });
  const hidden = locator => locator.waitFor({ state: 'hidden' });
  const focused = locator => locator.evaluate(el => document.activeElement === el);
  const writes = () => calls.filter(c => ['POST', 'PATCH', 'DELETE', 'PUT'].includes(c.method));
  const fits = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  const display = day => new Date(day + 'T12:00Z').toLocaleDateString('en-US',
    { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  async function findClaim(p, user) {
    const search = button(p, 'Search workspace');
    await shown(search);
    // The account label is visually hidden on the narrow phone layout.
    assert.equal(await p.locator('.workspace-account > span').textContent(), user);
    await search.click();
    const dialog = p.getByRole('dialog', { name: 'Search workspace' });
    await dialog.getByRole('combobox').fill(input.claim);
    const result = dialog.getByRole('option').filter({ hasText: input.claim });
    await shown(result);
    assert.equal(await dialog.getByRole('option').count(), 1);
    await result.click();
    await hidden(dialog);
    const panel = p.getByRole('region', { name: 'Case handoff' });
    await shown(panel);
    assert.equal(await p.locator('#matter-workspace-title').innerText(), input.client);
    assert((await panel.locator('header').first().innerText()).includes(expected.stage));
    assert(await fits(p), 'The handoff must fit the viewport');
    return panel;
  }

  const panel = await findClaim(page, 'Doug');
  const expectedOwner = scenario.jobs.bottlenecks.expected.rows.find(r => r.matterId === input.matterId).owner;
  assert((await panel.innerText()).includes('Owner ' + expectedOwner));
  const notes = button(panel, /^Read matter note/);
  assert.equal(await notes.count(), 2);
  assert((await notes.first().innerText()).includes(expected.change));
  assert((await notes.first().innerText()).includes(display(scenario.today)));
  assert.match(await notes.first().innerText(), /7:15\s*AM/);
  assert((await notes.last().innerText()).includes(display(scenario.date(-4))));
  const request = panel.locator('.handoff-requests li').filter({ hasText: expected.provider });
  await shown(request);
  assert((await request.innerText()).includes(expected.missing));
  const status = await panel.locator('dl').innerText();
  assert.match(status, /Records\s*Unconfirmed/);
  assert.match(status, /Bills\s*Marked complete/);
  await panel.scrollIntoViewIfNeeded();
  await capture('handoff-overview');

  async function readSource(link, body, day, closeWithEscape) {
    await link.click();
    const dialog = page.getByRole('dialog', { name: 'Source entry' });
    await shown(dialog);
    assert((await dialog.innerText()).includes(input.claim));
    assert((await dialog.innerText()).includes(input.client));
    assert.equal(await dialog.locator('time').innerText(), display(day));
    assert.equal(await dialog.locator('blockquote').textContent(), body);
    assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    if (closeWithEscape) await page.keyboard.press('Escape');
    else {
      await capture('handoff-correction');
      await button(dialog, 'Close source').click();
    }
    await hidden(dialog);
    assert(await focused(link), 'Return focus to the inspected source');
  }
  await readSource(notes.first(), expected.change + ' The earlier phone report was incorrect.', scenario.today, false);
  await readSource(notes.last(), 'Initial phone report said the bill and all visit notes were together.', scenario.date(-4), true);
  await readSource(button(panel, /^Read activity note/),
    'Document list corrected. See the clinic confirmation.', scenario.today, true);
  assert.equal(writes().length, 0, 'Reading sources must leave the file untouched');

  await button(panel, 'Add task for ' + input.client).click();
  const form = page.getByRole('dialog', { name: 'New task', exact: true });
  await shown(form);
  assert.equal(await form.getByLabel('Task matter').inputValue(), input.matterId);
  await form.getByLabel('Next action').fill(input.taskTitle);
  await form.getByLabel('Task owner').selectOption(input.owner);
  await form.getByLabel('Task due date').fill(input.dueDay);
  assert.equal(writes().length, 0);
  await button(form, 'Add Task').click();
  await hidden(form);
  await shown(button(panel, 'Open task ' + input.taskTitle));
  const saved = db.tasks.filter(t => t.title === input.taskTitle);
  assert.equal(saved.length, 1);
  const [row] = saved;
  assert.equal(row.owner, input.owner);
  assert.equal(row.status, 'open');
  assert.equal(row.matter_id, input.matterId);
  assert.equal(Date.parse(row.due_at), Date.parse(expected.dueAt));

  for (const [p, user] of [[page, 'Doug'], [other, 'Garrick']]) {
    await p.reload({ waitUntil: 'networkidle' });
    const refreshed = await findClaim(p, user);
    const task = button(refreshed, 'Open task ' + input.taskTitle);
    await shown(task);
    assert.equal(await task.count(), 1);
    assert((await task.innerText()).includes(input.owner));
    assert.equal(await task.locator('time').getAttribute('datetime'), input.dueDay);
    assert((await task.innerText()).includes(display(input.dueDay)));
    assert.match(await task.innerText(), /9:00\s*AM/);
    await task.click();
    const target = p.locator('#workspace-task-' + row.id);
    await shown(target);
    assert((await target.innerText()).includes(input.taskTitle));
    assert((await target.innerText()).includes(input.owner));
    assert.equal(await p.locator('#matter-workspace-title').innerText(), input.client);
    assert(await fits(p));
    if (p === page) await capture('handoff-saved-task');
  }
  assert.deepEqual(writes().map(c => [c.method, c.table]), [['POST', 'tasks']]);
};
