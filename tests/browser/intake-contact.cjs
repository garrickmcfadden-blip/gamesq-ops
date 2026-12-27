'use strict';

// Run against the fictional build in README.md. All writes stay in smoke.cjs.
const assert = require('node:assert/strict');
const { run } = require('./smoke.cjs');
const { makeScenario } = require('../scenarios/seeds.cjs');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const field = (scope, name) => scope.getByLabel(name, { exact: true });
const desktop = { width: 1440, height: 900 }, mobile = { width: 390, height: 844 };
const client = 'Ellis Ridge', claim = 'TEST-QA-8514', title = 'Incident near the library';
const number = '+1 (602) 555-0168', address = 'Ellis.R+QA@example.invalid';

async function review(page, role, phone, email) {
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await page.locator('.workspace-account > span').innerText(), role);
  await button(page, 'Search workspace').click();
  const search = page.getByRole('dialog', { name: 'Search workspace' });
  await search.getByRole('combobox').fill(claim);
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#matter-workspace-title').innerText(), client);
  assert((await page.locator('.case-facts').innerText()).includes(claim));
  const summary = page.getByRole('region', { name: 'Client contact', exact: true });
  await summary.waitFor();
  if (phone || email) {
    assert.equal(await summary.getByRole('listitem').count(), 1);
    assert.deepEqual(await summary.locator('dd').allInnerTexts(), [phone || 'Not on file', email || 'Not on file']);
  } else {
    assert.equal(await summary.getByRole('listitem').count(), 0);
    assert.match(await summary.innerText(), /No client phone or email on file/);
  }
}

async function trial({ phone = number, email = address, fault, clear = false, viewport = desktop }) {
  const { db, now } = makeScenario('A');
  const original = structuredClone(db);
  const viewers = viewport === mobile ? ['Doug', 'Garrick'] : ['Garrick', 'Doug'];
  const role = viewers[0].toLowerCase();
  const supplied = Boolean(phone || email);
  const committed = fault === 'lost';
  let first, readback;
  async function intercept({ call, reply, route }) {
    if (!fault || call.table !== 'contacts') return;
    if (!first && call.method === 'POST') {
      first = call.payload;
      if (committed) {
        db.contacts.unshift({ ...first, created_at: now });
        await route.abort('failed');
      } else await reply({ message: 'Synthetic insert rejected' }, 403);
      return true;
    }
    if (first && !readback && call.method === 'GET') {
      const filter = new URLSearchParams(call.query);
      if (filter.get('id') !== 'eq.' + first.id || filter.get('matter_id') !== 'eq.' + first.matter_id) return;
      readback = call;
      if (committed) {
        await reply({ message: 'Synthetic verification denied' }, 403);
        return true;
      }
      // A rejected insert gets the harness's normal empty result for this ID.
    }
  }

  await run(async ({ page, other, calls }) => {
    const writes = () => calls.filter(c => c.method !== 'GET');
    const signature = () => writes().map(c => c.method + ' ' + c.table);
    await button(page.locator('.workspace-navigation'), 'Matters').click();
    await button(page, 'New matter').click();
    const form = page.getByRole('form', { name: 'New matter intake' });
    for (const [label, value] of [['Client name', '  ' + client + '  '], ['Matter title', title],
      ['Claim number', claim], ['Client phone', '  ' + phone + '  '], ['Client email', '  ' + email + '  ']]) {
      await field(form, label).fill(value);
    }
    if (!fault && phone && email) {
      for (const [label, bad, valid] of [['Client phone', 'unknown', phone], ['Client email', 'missing-domain@', email]]) {
        const input = field(form, label);
        await input.fill(bad);
        await button(form, 'Create Matter').click();
        assert.equal(await input.getAttribute('aria-invalid'), 'true');
        await input.fill('  ' + valid + '  ');
      }
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.deepEqual(writes(), []);
    await button(form, 'Create Matter').click();
    const alert = page.getByRole('alert').filter({ hasText: 'Matter saved · Contact unconfirmed' });
    const saved = page.getByRole('region', { name: 'Saved intake' });
    if (fault) {
      await alert.waitFor();
      assert(readback, 'The initial contact read must check both the contact ID and the saved matter ID');
      assert.deepEqual(signature(), ['POST matters', 'POST contacts']);
      assert.equal(db.matters.length, original.matters.length + 1);
      assert.equal(db.contacts.length, original.contacts.length + Number(committed));
      assert.equal(db.contacts.filter(c => c.id === first.id).length, Number(committed));
      assert(await field(form, 'Client name').isDisabled());
      assert(await field(form, 'Client phone').isDisabled());
      assert.equal((await field(form, 'Client phone').inputValue()).trim(), phone);
      assert.equal((await field(form, 'Client email').inputValue()).trim(), email);
      assert.equal(await button(form, 'Retry original save').count(), 0);
      const retry = button(page, 'Retry client contact');
      await retry.waitFor();
      if (clear) {
        const dialog = page.getByRole('dialog', { name: 'Clear contact draft?' });
        await button(page, 'Clear contact draft').click();
        await button(dialog, 'Cancel').click();
        await alert.waitFor();
        assert(await retry.isEnabled());
        await button(page, 'Clear contact draft').click();
        await button(dialog, 'Clear contact draft').click();
        await dialog.waitFor({ state: 'hidden' });
      } else await retry.click();
      await alert.waitFor({ state: 'hidden' });
    }
    await saved.getByText(client, { exact: true }).waitFor();
    assert.equal(await button(saved, 'Add client contact').count(), supplied ? 0 : 1);
    assert.equal(await saved.getByText('Client contact on file', { exact: true }).count(), supplied && !clear ? 1 : 0);
    if (clear) assert.match(await saved.getByRole('alert').innerText(), /Contact save unconfirmed/);
    const expected = ['POST matters'];
    if (supplied) expected.push('POST contacts');
    if (fault && !clear) expected.push('POST contacts');
    assert.deepEqual(signature(), expected);
    const [matter, contact, retry] = writes().map(c => c.payload);
    assert(matter.id && matter.client_name === client && matter.claim_number === claim && matter.title === title);
    assert.equal(matter.adjuster_phone, null);
    assert(!Object.keys(matter).some(key => key !== 'adjuster_phone' && /phone|email/i.test(key)));
    assert(!JSON.stringify(matter).includes(number) && !JSON.stringify(matter).includes(address));
    const stored = supplied && (!clear || committed);
    if (supplied) {
      assert(contact.id && contact.id !== matter.id);
      assert.deepEqual(contact, { id: contact.id, matter_id: matter.id, role: 'client', name: client,
        phone: phone || null, email: email || null });
      if (fault && !clear) assert.deepEqual(retry, contact, 'Retry the same contact and draft on the original file');
    }
    original.matters.unshift({ ...matter, created_at: now, archived: false });
    if (stored) original.contacts.unshift({ ...contact, created_at: now });
    assert.deepEqual(db, original);
    await Promise.all([page, other].map((p, i) => review(p, viewers[i], stored ? phone : '', stored ? email : '')));
    assert.deepEqual(signature(), expected);
    assert.deepEqual(db, original);
    console.log('PASS', role, viewport.width, fault || [phone && 'phone', email && 'email'].filter(Boolean).join('+') || 'blank',
      clear ? 'clear draft' : fault ? 'contact retry' : 'intake', 'verified after both reloads');
  }, { db, now, role, team: true, context: { viewport }, intercept });
}

(async () => {
  await trial({});
  await trial({ viewport: mobile, email: '' });
  await trial({ phone: '' });
  await trial({ phone: '', email: '', viewport: mobile });
  for (const fault of ['lost', 'rejected']) {
    await trial({ fault, viewport: mobile });
    await trial({ fault, clear: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
