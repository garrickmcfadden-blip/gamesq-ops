'use strict';

// Job 5. The operator follows the visible report and milestone controls.
// Fixture IDs and intercepted writes are used only to verify the outcome.
module.exports = async function ({ page, db, calls, assert, scenario, job, capture, other }) {
  const { input, expected } = job;
  const period = input.thresholdDays + ' days';
  const ordered = [...expected.rows].sort((a, b) => b.days - a.days);
  const clinic = ordered.find(item => item.matterId === input.resolveId);
  const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' });
  const nav = p => button(p.locator('.workspace-navigation'), 'Firm review').click();
  const panel = page.getByRole('region', { name: 'Records and bills by age' });
  const over = button(panel, new RegExp('^Over ' + period));
  const within = button(panel, new RegExp('^' + period + ' or less'));
  const articles = panel.getByRole('article');
  const ids = () => articles.evaluateAll(rows => rows.map(row => row.dataset.matterId));
  const rowFor = person => panel.getByRole('article', { name: person.client, exact: true });
  const writes = () => calls.filter(call => call.method !== 'GET');
  const displayDate = date => new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', {
    timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
  });
  async function inspect(list, completeCount) {
    await panel.waitFor({ state: 'visible' });
    assert.equal(await panel.getByRole('spinbutton', { name: 'Days since first order' }).inputValue(), String(input.thresholdDays));
    assert.equal(await panel.getByRole('combobox', { name: 'Owner' }).inputValue(), '');
    const summary = await panel.locator('header p').innerText();
    assert(summary.includes(expected.activeCount + ' open matters checked'));
    assert(summary.includes(completeCount + ' marked complete for both'));
    assert.equal(await over.getAttribute('aria-pressed'), 'true');
    assert.equal(await over.locator('strong').innerText(), String(list.length));
    assert.deepEqual(await ids(), list.map(row => row.matterId));
    for (const person of list) {
      const row = rowFor(person);
      await row.scrollIntoViewIfNeeded();
      assert.equal(await row.getByRole('heading').innerText(), person.client);
      assert.equal(await row.locator('time').getAttribute('datetime'), person.day);
      assert.equal(await row.locator('time').innerText(), displayDate(person.day));
      assert.equal(await row.locator('.records-age strong').innerText(), person.days + ' days');
      assert.equal(await row.locator('.records-case b').innerText(), person.owner);
      assert.equal(await row.locator('.records-provider > p b').innerText(), person.provider);
      assert.equal(await row.locator('.records-provider > div b').innerText(), person.missing);
      assert.deepEqual(await row.locator('.records-flags span').allInnerTexts(), [
        person.missing === 'Itemized bill' ? 'Records complete' : 'Records unconfirmed',
        person.missing === 'Visit notes' ? 'Bills complete' : 'Bills unconfirmed',
      ]);
      assert(await button(row, 'Dates & records for ' + person.client).isEnabled());
      assert(await button(row, 'Add dated task for ' + person.client).isEnabled());
      if (page.viewportSize().width < 600 && completeCount === 2) await capture('order-' + person.days + '-days');
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Report fits the viewport');
  }

  await nav(page);
  await inspect(ordered, 2);
  await panel.locator('header').scrollIntoViewIfNeeded();
  await capture('three-orders-over-threshold');
  await within.click();
  assert.deepEqual(await ids(), [scenario.uid(6), scenario.uid(7)]);
  assert.deepEqual(await panel.locator('.records-age strong').allInnerTexts(), [period, '2 days']);
  assert.equal(await button(panel, /^Date unknown/).locator('strong').innerText(), '5');
  await over.click();
  assert.deepEqual(await ids(), ordered.map(item => item.matterId));

  await button(rowFor(clinic), 'Dates & records for ' + clinic.client).click();
  assert((await page.locator('#matter-workspace-title').innerText()).includes(clinic.client));
  assert.equal(await button(page.locator('.workspace-matter-nav'), 'Dates & records').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByLabel(/^Records Ordered$/i).inputValue(), clinic.day);
  const records = page.getByRole('checkbox', { name: /All medical records received/i });
  const bills = page.getByRole('checkbox', { name: /All medical bills received/i });
  assert.equal(await records.isChecked(), false);
  assert.equal(await bills.isChecked(), true);
  await records.scrollIntoViewIfNeeded();
  await capture('clinic-before-confirmation');
  assert.equal(writes().length, 0);

  // The scorer confirms receipt of the outstanding clinic notes at this point.
  const before = structuredClone(db.matter_milestones);
  await records.check();
  await page.getByText('Milestone saved.', { exact: true }).waitFor({ state: 'visible' });
  assert(await records.isChecked());
  assert(await bills.isChecked());
  await capture('clinic-records-confirmed');
  assert.equal(writes().length, 1);
  const [write] = writes();
  assert.equal(write.table, 'matter_milestones');
  const saved = db.matter_milestones.find(row => row.matter_id === input.resolveId);
  assert.equal(saved.medical_records_complete, true);
  assert.equal(saved.medical_records_complete_at.slice(0, 10), scenario.today);
  const previous = before.find(row => row.matter_id === input.resolveId);
  previous.medical_records_complete = true;
  previous.medical_records_complete_at = saved.medical_records_complete_at;
  assert.deepEqual(db.matter_milestones, before, 'Only the clinic records confirmation changed');

  await page.reload({ waitUntil: 'networkidle' });
  await nav(page);
  await inspect(ordered.filter(row => expected.remainingIds.includes(row.matterId)), 3);
  assert.deepEqual((await ids()).sort(), [...expected.remainingIds].sort());
  await panel.locator('header').scrollIntoViewIfNeeded();
  await capture('two-orders-after-reload');
  if (other) {
    await nav(other);
    await other.locator('#workspace-analytics-title').waitFor({ state: 'visible' });
    assert.equal(await other.locator('.records-aging').count(), 0);
  }
  assert.equal(writes().length, 1);
};
