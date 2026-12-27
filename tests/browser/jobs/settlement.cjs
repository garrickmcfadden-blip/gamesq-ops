'use strict';

// The coordinator supplies the seed, viewport and two offline sessions. Only
// quoted terms are entered. Fee dollars, reduced liens and nets are app results.
module.exports = async function settlement({ page, db, calls, assert, scenario, job, capture, other }) {
  const input = job.input;
  const { grossFee, afterCostsFee, grossNet, afterCostsNet, conservativeNet } = job.expected;
  const { gross, costs, lien, reduction, feePercent, client } = input;
  const before = structuredClone(db);
  const usd = n => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const section = (p, name) => button(p.locator('.workspace-matter-nav'), name).click();
  const sheet = page.locator('.net-comparison');
  const print = page.locator('body > .net-worksheet');
  const field = (name, offer = 'Current') => sheet.getByLabel(offer + ' offer · ' + name, { exact: true });
  const use = name => button(sheet, name).click();
  const money = (name, n) => field(name + ' in dollars').fill(String(n));
  const balance = (possible, i = 0) => sheet.locator(possible ? '.net-possible' : '.net-totals:not(.net-possible)').locator('strong').nth(i);
  const checkNet = async (possible, i, n) => {
    const text = await balance(possible, i).innerText();
    assert(text.endsWith(usd(n)), 'Unexpected ' + (possible ? 'possible' : 'conservative') + ' net of ' + text);
    assert(!text.includes('shortfall'));
  };
  async function openMoney(p, name) {
    await button(p, 'Search workspace').click();
    const search = p.getByRole('dialog', { name: 'Search workspace' });
    await search.getByRole('combobox').fill(name);
    await search.getByRole('option').filter({ hasText: name }).first().click();
    await p.locator('#matter-workspace-title').filter({ hasText: name }).waitFor();
    await section(p, 'Money');
  }
  const unchanged = () => {
    assert.deepEqual(db, before, 'Comparison must leave accepted amounts, payments and all other ledger data unchanged');
    assert.deepEqual(calls.filter(c => !['GET', 'HEAD', 'OPTIONS'].includes(c.method)), [], 'Comparison attempted a write');
  };

  await openMoney(page, client);
  await sheet.waitFor();
  assert.equal(await sheet.getByRole('textbox').count(), 10);
  await capture('settlement-start');
  await money('Gross offer', gross);
  await field('Fee method').selectOption('gross');
  await field('Attorney fee percentage').fill(String(feePercent));
  await use('Itemize costs for Current offer');
  await field('Cost 1 label').fill('Case expenses');
  await money('Cost 1 amount', costs);
  await use('Itemize liens for Current offer');
  await field('Lien 1 label').fill('Outstanding lien');
  await money('Lien 1 amount', lien);
  await field('Lien 1 reduction status').selectOption('proposed');
  await money('Lien 1 reduction', reduction);
  for (const possible of [false, true]) assert.match(await balance(possible).innerText(), /Incomplete/);
  await balance(false).scrollIntoViewIfNeeded();
  await capture('settlement-unknown-obligation');
  await money('Other obligations', 0);

  // Check 1. The entered percentage was the only fee input.
  assert.equal(await sheet.locator('.net-fee b').first().innerText(), usd(grossFee));
  assert.equal(await sheet.locator('.net-lien-balance > div').first().innerText(), usd(lien - reduction));
  await checkNet(true, 0, grossNet);
  await checkNet(false, 0, conservativeNet);
  await capture('settlement-gross-fee');
  unchanged();

  // Check 2. Change only the fee basis, holding all entered terms constant.
  await use('Copy current to hypothetical');
  await field('Fee method', 'Hypothetical').selectOption('after-costs');
  assert.deepEqual(await sheet.locator('.net-fee b').allInnerTexts(), [usd(grossFee), usd(afterCostsFee)]);
  await checkNet(true, 0, grossNet);
  await checkNet(true, 1, afterCostsNet);
  await checkNet(false, 1, afterCostsNet - reduction);
  const explanation = await sheet.locator('.net-explanation').innerText();
  for (const expected of [usd(gross), usd(gross - costs), usd(costs), usd(grossFee - afterCostsFee), 'Costs are deducted once']) {
    assert(explanation.includes(expected), 'Missing fee-basis explanation for ' + expected);
  }
  assert((await sheet.locator('.net-difference').innerText()).includes(usd(afterCostsNet - grossNet) + ' higher'));
  const effect=sheet.locator('.net-lien-effect');
  assert((await effect.innerText()).includes('Either offer would leave the client '+usd(reduction)+' more.'));
  await sheet.locator('.net-balances').scrollIntoViewIfNeeded();
  await capture('settlement-compared');

  // Check 3. A proposal cannot change the conservative client proceeds.
  assert.equal(await field('Lien 1 reduction status').inputValue(), 'proposed');
  await checkNet(false, 0, conservativeNet);
  unchanged();

  // Intercept only the OS print dialog. Exercise the actual print cascade and
  // Chromium PDF renderer without writing a file or sending anything to a printer.
  await page.evaluate(() => {
    const original = window.print;
    window.print = () => { window.print = original; document.body.dataset.printRequested = 'yes'; };
  });
  await use('Print worksheet');
  assert.equal(await page.locator('body').getAttribute('data-print-requested'), 'yes');
  await page.emulateMedia({ media: 'print' });
  try {
    await print.waitFor();
    assert.equal(await page.locator('body > :not(.net-worksheet):visible').count(), 0);
    const printed = await page.locator('body').innerText();
    assert(printed.includes('Either offer would leave the client '+usd(reduction)+' more.'));
    for (const expected of ['Draft', 'Settlement worksheet', 'Case expenses', 'Outstanding lien', 'Proposed',
      'Conservative net', 'Possible net', ...[gross, grossFee, costs, lien, reduction, lien - reduction,
        grossNet, afterCostsFee, afterCostsNet, conservativeNet].map(usd)]) {
      assert(printed.toLowerCase().includes(expected.toLowerCase()), 'Worksheet missing ' + expected);
    }
    for (const excluded of [client, input.matterId, 'Matter payments', 'Search workspace',
      ...db.matters.map(m => m.claim_number).filter(Boolean)]) {
      assert(!printed.includes(excluded), 'Out-of-scope information in print preview');
    }
    await capture('settlement-print-only');
    const pdf = await page.pdf({ format: 'Letter', displayHeaderFooter: false, printBackground: true });
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  } finally {
    await page.emulateMedia({ media: 'screen' });
  }

  // Independent offer edits, reset boundaries and staff isolation.
  await field('Lien 1 reduction status').selectOption('confirmed');
  assert((await effect.innerText()).includes('Hypothetical offer · '+usd(reduction)+' more.'));
  assert(!(await effect.innerText()).includes('Either offer'));
  await checkNet(false, 0, grossNet);
  await checkNet(true, 0, grossNet);
  await checkNet(false, 1, afterCostsNet - reduction);
  await section(page, 'History');
  await print.waitFor({ state: 'detached' });
  await section(page, 'Money');
  assert.equal(await field('Gross offer in dollars').inputValue(), '');
  await money('Gross offer', gross);
  await openMoney(page, scenario.jobs.resume.input.client);
  assert.equal(await field('Gross offer in dollars').inputValue(), '');
  await openMoney(other, client);
  assert.equal(await other.locator('.net-comparison, .net-worksheet').count(), 0);
  await page.reload({ waitUntil: 'networkidle' });
  await openMoney(page, client);
  assert.equal(await field('Gross offer in dollars').inputValue(), '');
  assert.equal(await sheet.getByRole('textbox').count(), 10);
  await capture('settlement-reloaded');
  unchanged();
  console.log('PASS settlement ' + scenario.seed + ' · app-calculated fees, proposed and confirmed liens, isolated print, no ledger writes');
};
