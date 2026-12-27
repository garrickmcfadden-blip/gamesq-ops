'use strict';

// Callback completion must travel through the signed-in task save path. All
// timeline, ownership and age checks read the same visible panel as the team.
module.exports = async function triage({ page, other, db, calls, assert, scenario, job, capture }) {
  const { input, expected } = job;
  const before = structuredClone(db.tasks);
  const writes = () => calls.filter(c => ['POST', 'PATCH', 'DELETE', 'PUT'].includes(c.method));
  const panel = p => p.getByRole('region', { name: 'Team commitments', exact: true });
  const callback = p => panel(p).locator('li[data-kind=task]').filter({ hasText: input.callbackTitle });
  const dateText = date => new Date(date + 'T12:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  async function inspect(p, complete) {
    const surface = panel(p);
    await surface.waitFor({ state: 'visible' });
    const event = surface.locator('li[data-timing=next]');
    assert.equal(await event.count(), 1);
    assert.equal(await event.locator('.commit-work strong').innerText(), expected.eventTitle);
    assert((await event.locator('.commit-work').innerText()).includes(expected.eventClient));
    assert.match(await event.locator('time').innerText(), /^8:45\s*AM$/);
    assert.equal(Date.parse(await event.locator('time').getAttribute('datetime')), Date.parse(expected.eventAt));
    assert.equal(await event.locator('.commit-done').count(), 0);
    assert.equal(await callback(p).count(), complete ? 0 : 1);
    if (!complete) {
      const row = callback(p);
      assert.equal(await row.locator('.commit-work strong').innerText(), input.callbackTitle);
      assert((await row.locator('.commit-work').innerText()).includes(input.client));
      assert((await row.locator('.commit-work b').innerText()).includes(expected.owner));
      assert.match(await row.locator('time').innerText(), /^10:00\s*AM$/);
      assert.equal(Date.parse(await row.locator('time').getAttribute('datetime')), Date.parse(expected.callbackAt));
    }
    const late = surface.locator('[data-overdue=true] li');
    assert.equal(await late.count(), expected.overdue.length);
    for (const record of expected.overdue) {
      const item = late.filter({ hasText: record.title });
      assert.equal(await item.count(), 1);
      assert((await item.locator('.commit-work').innerText()).includes(record.client));
      assert((await item.locator('.commit-work b').innerText()).includes(record.owner));
      assert.equal(await item.locator('.commit-time b').innerText(), record.days + (record.days === 1 ? ' day late' : ' days late'));
      assert.equal(await item.locator('time').getAttribute('datetime'), record.day);
      assert.equal(await item.locator('time').innerText(), dateText(record.day));
    }
    const shown = await surface.innerText();
    for (const id of expected.excludedIds) assert(!shown.includes(before.find(row => row.id === id).title));
    assert(await surface.evaluate(el => [...el.querySelectorAll('button')].every(btn => {
      const r = btn.getBoundingClientRect();
      return r.width >= 24 && r.height >= 24 && r.left >= 0 && r.right <= window.innerWidth + 1;
    })), 'All visible schedule controls fit the viewport and have usable targets');
  }

  assert.equal(await page.locator('.workspace-account > span').textContent(), 'Garrick');
  assert.equal(await other.locator('.workspace-account > span').textContent(), 'Doug');
  await inspect(page, false);
  await inspect(other, false);
  await capture('triage-commitments');
  await capture('triage-staff-before', other);
  assert.equal(writes().length, 0);
  const done = callback(page).getByRole('button', { name: 'Mark done · ' + input.callbackTitle + ' for ' + input.client, exact: true });
  await done.click();
  await page.getByText('Task save verified.', { exact: true }).waitFor({ state: 'visible' });
  await callback(page).waitFor({ state: 'detached' });
  await capture('triage-save-verified');
  await inspect(page, true);

  await Promise.all([page, other].map(p => p.reload({ waitUntil: 'networkidle' })));
  await inspect(page, true);
  await inspect(other, true);
  await capture('triage-reloaded');
  await capture('triage-staff-reloaded', other);
  assert.equal(writes().length, 1);
  const [write] = writes();
  assert.equal(write.table, 'tasks');
  assert.equal(write.method, 'PATCH');
  assert.equal(new URLSearchParams(write.query).get('id'), 'eq.' + input.callbackId);
  assert.deepEqual(write.payload, { status: expected.finalStatus });
  before.find(task => task.id === input.callbackId).status = expected.finalStatus;
  assert.deepEqual(db.tasks, before, 'Only the confirmed callback may change');
  console.log('PASS morning triage ' + scenario.seed + ' · one verified callback, both late tasks preserved for both users');
};
