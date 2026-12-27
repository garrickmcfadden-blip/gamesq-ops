'use strict';
// Run against the isolated build described in README.md. smoke.cjs permits
// only local app assets and intercepts the fictional backend in memory.
// MC_AXE_DETAILS=1 also prints each violation and manual review as JSON.
const assert = require('node:assert/strict');
const { run } = require('./smoke.cjs');
const { makeScenario } = require('../scenarios/seeds.cjs');
const { sharedFiles } = require('./identity-fixture.cjs');
const axePath = require.resolve('axe-core/axe.min.js');
const widths = [{ width: 1440, height: 900 }, { width: 390, height: 844 }];
const sections = ['Overview', 'Tasks', 'History', 'Dates & records', 'Details', 'Money'];
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const scans = [];

async function inspect(page, screen, dialog = false) {
  for (const viewport of widths) {
    await page.setViewportSize(viewport);
    const result = await page.evaluate(async dialog => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const root = dialog ? document.querySelector('dialog[open]') : document;
      if (!root) throw Error('Expected an open dialog');
      const report = await window.axe.run(root, { resultTypes: ['violations', 'incomplete'] });
      const nodes = rules => rules.flatMap(rule => rule.nodes.map(node => ({
        id: rule.id, impact: node.impact || rule.impact,
        target: node.target.join(' > '), html: node.html.replace(/\s+/g, ' ').slice(0, 180),
        why: node.failureSummary?.replace(/\s+/g, ' ').trim() || rule.help,
      })));
      return {
        version: report.testEngine.version,
        failures: nodes(report.violations),
        review: nodes(report.incomplete),
      };
    }, dialog);
    scans.push({ screen, width: viewport.width, ...result });
  }
}

async function visit(role) {
  const { db, now } = makeScenario('A');
  await run(async ({ page, calls }) => {
    await page.addScriptTag({ path: axePath });
    if (role === 'anonymous') {
      await page.locator('.signin input[type=email]').waitFor();
      await inspect(page, 'Sign-in');
    } else {
      const nav = page.locator('.workspace-navigation');
      const tabs = page.locator('.workspace-matter-nav');
      await page.locator('.daily-brief').waitFor();
      await inspect(page, 'Today');
      await page.getByRole('button', {name:/^File check/}).click();
      await inspect(page, 'Open file check');
      const check = page.locator('.file-check');
      await check.locator('.task-plan-open').first().click();
      await inspect(page, 'Set task date', true);
      await page.keyboard.press('Escape');
      await check.getByRole('button',{name:'Log conversation'}).first().click();
      await inspect(page, 'Verify conversation');
      await button(check,'Cancel').click();
      await check.getByRole('button',{name:/^Start review/}).click();
      await inspect(page,'File review');
      await button(check,'Summary').click();
      await inspect(page,'Review summary');
      await button(check,'End review').click();
      await button(check,'Clear progress').click();
      await button(nav, 'Matters').click();
      await inspect(page, 'Matters');
      await button(page, 'New matter').click();
      const intake = page.locator('.matter-intake');
      await intake.waitFor();
      await inspect(page, 'New matter');
      await intake.getByLabel('Client name', {exact:true}).fill(db.matters[0].client_name);
      await intake.locator('summary').click();
      await intake.locator('.intake-matches').waitFor();
      await inspect(page, 'Intake match');
      await button(nav, 'Case file').click();
      await page.locator('#matter-workspace-title').waitFor();
      for (const name of sections) {
        const tab = tabs.getByRole('button', { name: new RegExp('^' + name + '\\b') });
        await tab.click();
        assert.equal(await tab.getAttribute('aria-pressed'), 'true');
        await inspect(page, name);
      }
      for (const name of ['Agenda', 'Firm review']) {
        await button(nav, name).click();
        await inspect(page, name);
      }
      await page.locator('.records-aging').getByRole('button',{name:/Provider requests/i}).first().click();
      await inspect(page,'Provider requests');
      await page.locator('.firm-metrics').getByRole('button', { name: /^Show .*missing .*Projected/ }).click();
      await inspect(page,'Missing projections');
      const fees=page.getByRole('region',{name:'Fee receipts'});
      await fees.getByRole('button',{name:/^Compare collected fees/}).click();
      await fees.getByLabel('Fee ledger').fill('2027-05-04 Q1 101.05');
      await fees.getByLabel('Operating deposits').fill('2027-05-05 Q1 101.04');
      await button(fees,'Compare receipts').click();
      await inspect(page,'Fee exceptions');
      for (const name of ['Search workspace', 'New task']) {
        await button(page, name).click();
        const modal = page.getByRole('dialog', { name, exact: true });
        await modal.waitFor();
        await inspect(page, name, true);
        if(name==='Search workspace'){
          await modal.getByRole('combobox').fill('Reed');
          await inspect(page,'Caller match',true);
        }
        await page.keyboard.press('Escape');
        await modal.waitFor({ state: 'hidden' });
      }
    }
    assert(!calls.some(c => c.method !== 'GET'), 'The audit must be read-only');
  }, { db, now, role, context: { viewport: widths[0], reducedMotion: 'reduce' } });
}

async function sharedNames(){
  const {db,now,ids}=sharedFiles();
  await run(async({page,calls})=>{
    await page.addScriptTag({path:axePath});
    const nav=page.locator('.workspace-navigation');
    await button(nav,'Matters').click();
    await inspect(page,'Directory with shared details');
    await button(nav,'Today').click();
    await page.getByRole('button',{name:/^File check/}).click();
    const files=page.locator('.file-check');
    await files.getByRole('button',{name:/^Shared details/}).click();
    await inspect(page,'Shared details');
    await files.getByRole('button',{name:/^Compare files/}).first().click();
    await inspect(page,'Compare files',true);
    await page.keyboard.press('Escape');
    await button(files,'Open tasks').first().click();
    await page.locator('.file-heading .identity-summary').waitFor();
    await inspect(page,'File heading with shared details');
    await button(page,'New task').click();
    await page.getByLabel('Task matter',{exact:true}).selectOption(ids.first);
    await inspect(page,'Select matching file',true);
    assert(calls.every(c=>c.method==='GET'));
  },{db,now,context:{viewport:widths[0],reducedMotion:'reduce'}});
}

function report() {
  const issues = new Map();
  const review = new Map();
  for (const { screen, width, failures, review: incomplete } of scans) {
    for (const [group, list] of [[issues, failures], [review, incomplete]]) {
      for (const node of list) {
        if (!group.has(node.id)) group.set(node.id, []);
        group.get(node.id).push({ screen, width, ...node });
      }
    }
  }
  const count = scans.reduce((total, scan) => total + scan.failures.length, 0);
  console.log('axe ' + scans[0]?.version + ' · ' + scans.length + ' scans · ' + count + ' failing node occurrences · ' + issues.size + ' rules');
  for (const [rule, nodes] of [...issues].sort()) {
    const totals = new Map();
    const examples = new Map();
    for (const node of nodes) {
      if (!totals.has(node.screen)) totals.set(node.screen, [0, 0]);
      totals.get(node.screen)[node.width === 1440 ? 0 : 1]++;
      const key = node.target.replace(/:nth-(child|of-type)\(\d+\)/g, '') + node.why;
      const example = examples.get(key);
      if (example) example.count++;
      else examples.set(key, { ...node, count: 1 });
    }
    console.log(rule + ' (' + nodes[0].impact + ') · ' + nodes.length + ' · 1440/390 ' +
      [...totals].map(([screen, pair]) => screen + ' ' + pair.join('/')).join(', '));
    for (const n of [...examples.values()].sort((a,b) => b.count - a.count).slice(0, 6)) {
      console.log('  ' + n.count + ' × ' + n.screen + ' ' + n.width + ' ' + n.target + ' · ' + n.html + '\n  ' + n.why);
    }
  }
  if (review.size) console.log('Manual review · ' + [...review].sort().map(([rule, nodes]) => rule + ' ' + nodes.length).join(', '));
  if (process.env.MC_AXE_DETAILS === '1') {
    for (const [kind, groups] of [['violation', issues], ['review', review]]) {
      for (const nodes of groups.values()) for (const n of nodes) console.log(JSON.stringify({ kind, ...n }));
    }
  }
  if (count) process.exitCode = 1;
}

(async () => {
  try {
    await visit('anonymous');
    await visit('garrick');
    await sharedNames();
    assert.equal(scans.length, 58);
  } finally {
    report();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
