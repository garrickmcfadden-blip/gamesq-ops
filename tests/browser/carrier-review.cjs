'use strict';

// Offline Attorney review rehearsal. Only the supplied synthetic DB is changed.
const fs = require('node:fs/promises');
const path = require('node:path');
const { run } = require('./smoke.cjs');
const { makeScenario, SEEDS } = require('../scenarios/seeds.cjs');
const title = 'Check records and bills';
const warning = 'Check open request against completion marks';
const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' });
const display = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {
  timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric',
});

function fixture(seed) {
  const scenario = makeScenario(seed);
  const { db, date, stamp, uid, today, jobs } = scenario;
  const { input, expected } = jobs.handoff;
  const { client, matterId, claim } = input;
  const order = jobs.bottlenecks.expected.rows.find(r => r.matterId === matterId);
  const decoy = db.matters.find(m => m.id === uid(6));
  decoy.client_name = client;
  decoy.title = client + ' · ' + decoy.claim_number;
  db.contacts.find(c => c.matter_id === decoy.id && c.role === 'client').name = client;
  for (const id of [matterId, decoy.id]) {
    Object.assign(db.matter_milestones.find(m => m.matter_id === id), {
      medical_records_complete: true, medical_records_complete_at: date(-2),
      medical_bills_complete: true, medical_bills_complete_at: date(-3),
    });
  }
  // Both flags are true on both files. Only one has the open request.
  db.tasks.push({ id: uid(940), matter_id: decoy.id, owner: 'Garrick', title,
    status: 'open', priority: 'medium', due_at: stamp(1, 9), created_at: stamp(-1, 9) });
  const decoyText = 'Different file with the same client name.';
  db.matter_notes.push({ id: uid(941), matter_id: decoy.id, body: decoyText, created_at: stamp(0, 7, 30) });
  const original = db.matter_notes.find(n => n.id === uid(600));
  original.created_at = stamp(-20, 11);
  const correction = expected.change + ' The earlier phone report was incorrect.';
  const carrier = date(-16), reported = date(-18), scheduled = date(4);
  const update = 'Carrier update sent · ' + carrier;
  const same = 'Confirm what was included in the update.';
  const unknown = 'Undated entry for source review.';
  const plan = 'Care · Visit scheduled · ' + scheduled + ' · As of ' + date(-17);
  const delayed = 'Inbound call · ' + reported + ' · [Client] Could not lift the laundry basket.';
  db.matter_notes.push({ id: uid(942), matter_id: matterId, body: unknown, created_at: null });
  db.activity_log.push(
    { id: uid(943), matter_id: decoy.id, activity_type: 'note', summary: 'Carrier update sent · ' + today, created_at: stamp(0, 7) },
    ...[[update, stamp(-16, 11)], [same, stamp(-16, 17)], [plan, stamp(-17, 9)],
      [delayed, new Date(stamp(-1, 23, 40)).toISOString()]].map(([summary, created_at], i) => ({
      id: uid(944 + i), matter_id: matterId, activity_type: summary === delayed ? 'call' : 'note', summary, created_at,
    })),
  );
  return { scenario, matterId, claim, client, decoy, decoyText, order, expected, carrier, reported, scheduled,
    correction, update, same, unknown, plan, delayed, original: original.body };
}

async function rehearsal(seed, device, width) {
  const f = fixture(seed);
  const { db, now, date, stamp, today } = f.scenario;
  const before = structuredClone(db);
  const due = date(3);
  const out = process.env.MC_CARRIER_EVIDENCE;
  const dir = out && path.resolve(out, seed + '-' + device);
  if (dir) await fs.mkdir(dir, { recursive: true });

  await run(async ({ page, other, calls, assert }) => {
    const captures = async label => {
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 &&
        [...document.querySelectorAll('.carrier-sheet, .carrier-scroll')].every(el => el.scrollWidth <= el.clientWidth + 1)));
      if (dir) await page.screenshot({ path: path.join(dir, label + '.png'), animations: 'disabled' });
    };
    const writes = () => calls.filter(c => !['GET', 'HEAD', 'OPTIONS'].includes(c.method));
    const brief = page.locator('.daily-brief');
    const row = brief.locator('.brief-row').filter({ hasText: f.claim });
    const panel = page.getByRole('dialog', { name: 'Carrier evidence review' });
    const log = panel.getByRole('region', { name: 'Notes and activity' });
    const save = button(panel, 'Save review task');
    const close = button(panel, 'Close evidence review');
    const dueInput = panel.getByLabel('Review date');
    const sources = log.locator('details');
    const visibleBodies = () => sources.locator('.carrier-excerpt').allTextContents();
    const verifyDoug = async () => {
      await other.locator('.workspace-navigation').waitFor();
      assert.equal(await other.locator('.workspace-account > span').textContent(), 'Doug');
      assert.equal(await other.locator('.daily-brief, .carrier-entry, .carrier-sheet').count(), 0);
      assert.equal(await button(other, 'Review carrier evidence').count(), 0);
    };
    const openPanel = async () => {
      await button(brief, /^Attorney review/).click();
      await brief.getByLabel('Search brief').fill(f.client);
      await row.waitFor();
      assert.equal(await brief.locator('.brief-row').count(), 2);
      const decoy = brief.locator('.brief-row').filter({ hasText: f.decoy.claim_number });
      assert.match(await decoy.innerText(), /consider demand timing/i);
      assert.doesNotMatch(await row.innerText(), /consider demand timing/i);
      assert((await row.innerText()).includes(warning));
      await row.locator('.brief-line').click();
      assert.match(await row.locator('.carrier-entry').innerText(), /1 open provider request overlaps/);
      await button(row, 'Review carrier evidence').click();
      await panel.waitFor();
      assert.equal(await panel.locator('h2').innerText(), f.client);
      assert((await panel.locator('header').innerText()).includes(f.claim));
      assert(!(await panel.textContent()).includes(f.decoyText));
    };
    await verifyDoug();
    await openPanel();
    assert.deepEqual(await panel.locator('.carrier-stats strong').allInnerTexts(),
      [display(f.carrier), 'Marked complete', 'Marked complete']);
    const conflict = panel.getByRole('region', { name: 'Check open requests' });
    assert.equal(await conflict.locator('strong').innerText(), f.expected.provider + ' · ' + f.expected.missing);
    assert.match(await conflict.innerText(), /Marked complete · records/);
    assert.match(await conflict.innerText(), /cannot establish what is missing/);
    const checks = await panel.locator('.carrier-checks').innerText();
    assert(checks.includes(display(f.order.day) + ' (' + f.order.days + ' days ago)'));
    assert(checks.includes('Scheduled visit · ' + display(f.scheduled) + '. Verify attendance separately.'));
    await captures('panel');

    assert.match(await log.innerText(), /Same-day order is unknown/);
    assert.match(await log.innerText(), /cannot establish what was sent/);
    await button(log, 'Show more entries').click();
    const all = await visibleBodies();
    assert.equal(all.length, 8);
    assert(all.includes(f.original) && all.includes(f.plan) && !all.includes(f.decoyText));
    assert(all.indexOf(f.correction) < all.indexOf(f.original));
    await button(log, /^Same day or unclear/).click();
    assert.deepEqual(await visibleBodies(), [f.same, f.update, f.unknown]);
    await button(log, /^Logged since/).click();
    assert.deepEqual(await visibleBodies(), ['Document list corrected. See the clinic confirmation.', f.correction, f.delayed]);
    for (const [body, dates] of [[f.correction, 'Logged ' + display(today)],
      [f.delayed, 'Logged ' + display(date(-1)) + ' · Reported ' + display(f.reported)]]) {
      const item = sources.filter({ hasText: body });
      assert.equal(await item.locator('small').innerText(), dates);
      await item.locator('summary').click();
      await item.locator('blockquote').waitFor();
      assert.equal(await item.locator('blockquote').textContent(), body);
    }
    await sources.last().scrollIntoViewIfNeeded();
    await captures('log');

    assert(await save.isDisabled());
    await dueInput.fill(date(-1));
    assert(await save.isDisabled());
    await dueInput.fill(due);
    assert(await save.isEnabled());
    assert.equal(writes().length, 0);
    assert.deepEqual(db, before);
    await save.click();
    const status = panel.locator('.carrier-next').getByRole('status');
    await status.waitFor();
    assert.equal(await status.innerText(), 'Review task verified for ' + display(due) + '.');
    await status.scrollIntoViewIfNeeded();
    await captures('task');
    assert.equal(await save.count(), 0);
    await close.click();
    await page.reload({ waitUntil: 'networkidle' });
    await openPanel();
    assert((await panel.locator('.carrier-next').innerText()).includes('Garrick already has this task · ' + display(due)));
    assert.equal(await save.count(), 0);
    assert.equal(await dueInput.count(), 0);
    await close.click();

    await button(page.locator('.workspace-navigation'), 'Firm review').click();
    const readiness = page.locator('.readiness');
    await button(readiness, /^Records & bills/).click();
    await readiness.getByLabel('Search this group').fill(f.claim);
    const finding = readiness.getByRole('article');
    assert.equal(await finding.count(), 1);
    assert((await finding.innerText()).includes(warning));
    assert((await finding.innerText()).includes(f.client));
    const details = page.locator('.records-aging details').filter({ hasText: 'Check completion marks' });
    await details.locator('summary').click();
    const flagged = await details.innerText();
    for (const text of [f.client, f.expected.provider, f.expected.missing]) assert(flagged.includes(text), text);
    assert(!flagged.includes(f.decoy.claim_number));
    await other.reload({ waitUntil: 'networkidle' });
    await verifyDoug();

    assert.deepEqual(writes().map(c => [c.method, c.table]), [['POST', 'tasks']]);
    const saved = db.tasks.filter(t => t.title === title && t.matter_id === f.matterId);
    assert.equal(saved.length, 1);
    const task = saved[0];
    assert.deepEqual(writes()[0].payload, { id: task.id, matter_id: f.matterId, owner: 'Garrick',
      title, status: 'open', priority: 'medium', due_at: new Date(stamp(3, 9)).toISOString() });
    assert.deepEqual({ ...db, tasks: db.tasks.filter(t => t.id !== task.id) }, before);
    console.log('PASS', seed, device, 'carrier review, chronology, source text, single verified task and firm review');
  }, { db, now, team: true, context: { viewport: { width, height: width === 390 ? 844 : 900 } } });
}

(async () => {
  for (const seed of SEEDS) {
    await rehearsal(seed, 'desktop', 1440);
    await rehearsal(seed, 'phone', 390);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
