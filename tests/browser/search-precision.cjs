'use strict';
// Use the isolated synthetic build from README.md and the in-memory smoke harness.
const { run, fixture, uid } = require('./smoke.cjs');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

function sample() {
  const db = fixture();
  const names = ['QA 0244', 'Rowan Hart', 'Rowan Hart', '6025550127'];
  names.forEach((name, i) => {
    Object.assign(db.matters[i], { client_name: name, title: 'Library intersection' });
    db.contacts[i].name = name;
  });
  Object.assign(db.matters[1], { claim_number: 'QA-0244', incident_date: '2025-01-12',
    adjuster_name: 'Sky Ridge', adjuster_phone: '+1 (602) 555-0127' });
  Object.assign(db.matters[2], { claim_number: 'QA-02449', incident_date: '2023-11-02' });
  db.contacts[0].phone = '602-555-0127 x35';
  db.contacts.push({ id: uid(230), matter_id: uid(3), role: 'provider', name: 'Cactus Clinic',
    email: 'frontdesk@example.invalid', phone: '602-555-0189' });
  return db;
}

async function check({ page, assert, calls, db }) {
  const before = structuredClone(db);
  const trigger = button(page, 'Search workspace');
  const dialog = page.getByRole('dialog', { name: 'Search workspace' });
  const search = dialog.getByRole('combobox');
  const options = dialog.getByRole('option');
  const selected = dialog.getByRole('option', { selected: true });
  const facts = page.getByRole('region', { name: 'Case facts' });
  const width = page.viewportSize().width;
  const mobile = width < 600;
  const find = async text => {
    if (!await dialog.isVisible()) {
      if (mobile) await trigger.tap();
      else await page.keyboard.press('Control+k');
      await search.waitFor();
      assert.equal(await search.inputValue(), '');
      assert(await search.evaluate(el => el === document.activeElement));
    }
    await search.fill(text);
  };
  const opened = async claim => {
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#matter-workspace-title').innerText(), 'Rowan Hart');
    assert.equal(await facts.locator('.case-facts-claim dd').innerText(), claim);
  };

  await trigger.waitFor();
  await find('qa 02/44');
  assert.equal(await options.count(), 3);
  assert.equal(await search.getAttribute('aria-activedescendant'), 'result-0');
  assert.match(await selected.innerText(), /Exact claim/);
  await search.press('Enter');
  await opened('QA-0244');
  await find('(602) 555-0127');
  assert.equal(await options.count(), 3);
  assert.match(await selected.innerText(), /Adjuster phone · Sky Ridge · ending 0127/);
  await search.press('Enter');
  await opened('QA-0244');

  await find('Rówan Hart');
  assert.equal(await options.count(), 2);
  assert.equal(await selected.count(), 0);
  assert.equal(await search.getAttribute('aria-activedescendant'), null);
  const footer = dialog.locator('footer');
  assert.match(await footer.innerText(), /↑ ↓ to select/);
  assert.doesNotMatch(await footer.innerText(), /Enter/);
  await search.press('Enter');
  assert(await dialog.isVisible(), 'Ambiguous name must wait for a choice');
  assert.match(await dialog.locator('#desk-choose').innerText(), /Multiple matches/);
  assert.match(await dialog.innerText(), /Crash Jan 12, 2025/);
  assert.match(await dialog.innerText(), /Crash Nov 2, 2023/);
  if (mobile) {
    // A short viewport exercises the same constrained dialog as a phone keyboard.
    await page.setViewportSize({ width, height: 350 });
    await page.waitForFunction(() => {
      const box = document.querySelector('.desk-search[open]').getBoundingClientRect();
      const list = document.querySelector('#desk-results');
      return box.bottom <= visualViewport.height && box.left >= 0 && box.right <= innerWidth &&
        list.clientHeight >= 80 && list.scrollWidth <= list.clientWidth + 1;
    });
    await options.filter({ hasText: 'Nov 2, 2023' }).tap();
    await page.setViewportSize({ width, height: 844 });
  } else {
    await search.press('ArrowDown');
    assert.equal(await search.getAttribute('aria-activedescendant'), 'result-0');
    assert.match(await footer.innerText(), /Enter to open/);
    await search.press('ArrowDown');
    assert.match(await selected.innerText(), /Nov 2, 2023/);
    await search.press('Enter');
  }
  await opened('QA-02449');
  await find('Hart 1/12/2025');
  assert.equal(await options.count(), 1);
  await search.press('Enter');
  await opened('QA-0244');

  await find('frontdesk@example.invalid');
  assert.match(await selected.innerText(), /Provider email · Cactus Clinic/);
  assert(!/555-0189|example.invalid/.test(await selected.innerText()));
  await find('6025550189');
  assert.match(await selected.innerText(), /Provider phone · Cactus Clinic · ending 0189/);
  await search.press('Enter');
  await opened('QA-02449');
  for (const term of ['Parker Green', 'Archived task sentinel', 'Completed task sentinel', '---']) {
    await find(term);
    await search.press('Enter');
    assert.equal(await options.count(), 0);
    await dialog.getByText(/No match/).waitFor();
  }
  await search.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await find('preferred contact method');
  assert.match(await selected.innerText(), /Open task/);
  await search.press('Enter');
  await page.locator('#workspace-task-' + uid(103) + ':focus').waitFor();
  assert.deepEqual(db, before);
  assert(calls.every(c => c.method === 'GET'), 'Search should be read-only');
  assert(!calls.some(c => /frontdesk|02449|6025550189/i.test(c.query)));
  console.log('PASS search', width, 'identifier priority, duplicate choice, contact reasons, task focus and exclusions');
}

(async () => {
  await run(check, { db: sample() });
  await run(check, { db: sample(), role: 'doug', context: { viewport: { width: 390, height: 844 }, hasTouch: true } });
})().catch(error => { console.error(error); process.exitCode = 1; });
