// Only the isolated build and synthetic backend in smoke.cjs.
const { run, fixture, uid } = require('./smoke.cjs');
const review = page => page.locator('.workspace-navigation').getByRole('button', { name: 'Firm review' }).click();
const panel = page => page.getByRole('region', { name: 'Open pipeline' });

function sample() {
  const db = fixture();
  const source = ['Search', ' Search ', 'Referral', null, 'Search', 'Search', 'Workshop'];
  const value = [10000.10, null, 0, 1.23, 80000, 90000, null];
  db.matters.forEach((m, i) => Object.assign(m, { source_type: source[i], projected_value: value[i] }));
  db.money_items = [[2, .10], [2, .20], [1, 0], [3, null], [5, 7000], [6, 8000]].map(([n, amount], i) => ({
    id: uid(700 + i), matter_id: uid(n), amount, status: 'Follow-up ' + i, next_step: 'Check file',
  }));
  return db;
}

async function inspect({ page, calls, assert }) {
  const region = panel(page);
  const metric = name => region.locator('.firm-metrics').getByRole('button', { name });
  const project = metric(/^Projected value/), tracked = metric(/^Payment entries/), sources = metric(/^Source performance/);
  const rows = region.locator('#firm-breakdown .firm-rows button');
  const fit = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await review(page);
  assert.equal(await project.locator('strong').innerText(), '$10,001.33');
  assert.match(await project.innerText(), /3 of 5 matters/);
  assert.equal(await tracked.locator('strong').innerText(), '$0.30');
  assert.match(await tracked.innerText(), /3 of 4 entries/);
  assert.match(await sources.innerText(), /3 sources/);
  assert.match(await region.innerText(), /cash collected/);
  assert(!(await region.innerText()).includes('Parker Green'));
  await fit();
  await metric('Show 2 missing · Projected value').click();
  assert.equal(await rows.count(),2);
  assert(await region.getByLabel('Missing amounts only').isChecked());
  await region.getByLabel('Missing amounts only').uncheck();
  assert.equal(await rows.count(), 5);
  assert.equal(await rows.filter({ hasText: 'Sam Vale' }).locator('strong').innerText(), '$0');
  await region.getByLabel('Missing amounts only').check();
  assert.equal(await rows.count(), 2);
  await rows.filter({ hasText: 'Robin Fields' }).click();
  await page.locator('#matter-projected-value:focus').waitFor();
  assert.match(await page.locator('#matter-workspace-title').innerText(), /Robin Fields/);
  await review(page);
  await sources.click();
  const source = region.locator('.firm-source summary');
  assert.equal(await source.count(), 4);
  assert.equal(await source.filter({ hasText: 'Workshop' }).locator('strong').innerText(), 'Unknown');
  assert.equal(await source.filter({ hasText: 'Referral' }).locator('strong').innerText(), '$0');
  assert.match(await source.filter({ hasText: 'Search' }).innerText(), /1 of 2 with a projection/);
  await region.getByLabel('Missing sources only').check();
  await source.click();
  await fit();
  await rows.filter({ hasText: 'Kai Hart' }).click();
  await page.locator('#matter-source-type:focus').waitFor();
  await review(page);
  await metric('Show 1 missing · Payment entries').click();
  assert.equal(await rows.count(),1);
  await region.getByLabel('Missing amounts only').uncheck();
  assert.equal(await rows.count(), 4);
  await region.getByLabel('Missing amounts only').check();
  assert.equal(await rows.count(), 1);
  await rows.first().click();
  await page.locator('#matter-payment-' + uid(703) + ':focus').waitFor();
  assert.match(await page.locator('#matter-workspace-title').innerText(), /Sam Vale/);
  await review(page);
  await region.locator('.firm-inactive summary').click();
  assert.match(await region.innerText(), /Terry Blue/);
  assert(!(await region.innerText()).includes('Parker Green'));
  await fit();
  assert(calls.every(call => call.method === 'GET'));
}

(async () => {
  await run(inspect, { db: sample() });
  await run(inspect, { db: sample(), role: 'doug', context: { viewport: { width: 390, height: 844 } } });
  await run(async ({ page, assert }) => {
    await review(page);
    const values = panel(page).locator('.firm-metrics strong');
    await values.first().waitFor();
    assert.deepEqual(await values.allInnerTexts(), ['Unknown', 'No entries', '1 source']);
  });
})().catch(error => { console.error(error); process.exitCode = 1; });
