'use strict';
// Only the offline fixture is permitted. No sign-in link is requested.
const { run, fixture } = require('./smoke.cjs');
const views = [[1440,900],[390,844],[320,568],[768,1024],[844,390],[1920,1000],[1024,1300]];
const focus = element => element.evaluate(el => el === document.activeElement);
async function size(page, assert, width, height) {
  await page.setViewportSize({width,height});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Width ' + width);
}

(async () => {
  await run(async ({ page, calls, assert }) => {
    const field = page.getByLabel('Work email');
    const submit = page.getByRole('button', { name: 'Email me a sign-in link', exact: true });
    await page.getByRole('heading', { name: 'Mission Control Sign-In', exact: true }).waitFor();
    for (const [width,height] of views) {
      await size(page, assert, width, height);
      const box = await submit.boundingBox();
      assert(box.height >= 44 && box.y + box.height <= height, 'Button in view at ' + width);
      assert((await field.boundingBox()).height >= 44);
    }
    await size(page, assert, 390, 844);
    await page.keyboard.press('Tab');
    assert(await focus(field));
    await field.fill('nobody@example.invalid');
    await page.keyboard.press('Tab');
    assert(await focus(submit));
    await page.keyboard.press('Enter');
    await page.getByRole('status').getByText(/Use an authorized/).or(page.getByText(/Use an authorized/)).first().waitFor();
    assert.equal(await page.locator('.daily-brief,.workspace-navigation').count(), 0);
    assert.equal(calls.length, 0);
  }, { role: 'anonymous' });

  const db = fixture();
  const note = 'Confirmed the itemized bill arrived.';
  Object.assign(db.matters[0], {
    last_activity: note, claim_number: 'AZ-37022-R', incident_date: '2024-02-29',
    statute_date: '2027-06-14', adjuster_name: 'Rae Davis', adjuster_phone: '602-555-0142',
  });
  await run(async ({ page, calls, assert }) => {
    await page.locator('.workspace-navigation').getByRole('button',{ name:'Case file', exact:true }).click();
    const facts = page.getByRole('region',{ name:'Case facts' });
    const handoff = page.getByRole('region',{name:'Case handoff'});
    await facts.waitFor();
    assert.equal(await page.locator('#matter-workspace-title').innerText(), 'Avery Lane');
    assert.equal(await page.getByText(note, { exact:true }).count(), 1);
    assert((await handoff.innerText()).includes('Date unknown'));
    assert((await handoff.innerText()).includes(note));
    assert.equal(await handoff.locator('.handoff-summary time').count(), 0);
    assert.equal(await handoff.locator('.handoff-citation').count(), 0);
    const text = await facts.innerText();
    for (const s of ['AZ-37022-R','Feb 29, 2024','Jun 14, 2027','Rae Davis','602-555-0142']) assert(text.includes(s), s);
    for (const [width,height] of views) await size(page,assert,width,height);
    assert.equal(calls.filter(c => c.method !== 'GET').length, 0);
  },{db});
  console.log('PASS keyboard login, seven sizes, undated summary and date-only case facts without writes');
})().catch(error=>{console.error(error);process.exitCode=1;});
