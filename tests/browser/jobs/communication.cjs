'use strict';

module.exports = async function communication({ page, db, calls, assert, scenario, job, capture, advance }) {
  const { input, expected } = job;
  const base = structuredClone(db.activity_log);
  const writes = () => calls.filter(c => !['GET', 'HEAD', 'OPTIONS'].includes(c.method));
  const btn = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' });
  const shown = loc => loc.waitFor({ state: 'visible' });
  const display = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US',
    { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  const panel = page.getByRole('region', { name: 'Contact timeline' });
  const metric = key => panel.locator('[data-kind="' + key + '"]');
  const report = panel.locator('.contact-report');
  const entry = label => report.getByRole('listitem').filter({ has: page.getByText(label, { exact: true }) });
  const reload = () => page.reload({ waitUntil: 'domcontentloaded' });

  async function openHistory() {
    await btn(page, 'Search workspace').click();
    const search = page.getByRole('dialog', { name: 'Search workspace' });
    await search.getByRole('combobox').fill(input.client);
    await search.getByRole('option').filter({ hasText: input.client }).first().click();
    assert.equal(await page.locator('#matter-workspace-title').innerText(), input.client);
    await btn(page.locator('.workspace-matter-nav'), 'History').click();
    await shown(panel);
  }

  async function dates(incoming) {
    for (const [key, day] of [['reached', expected.conversationDay], ['attempted', expected.attemptDay],
      ['sent', expected.carrierDay], ['clientInbound', incoming]]) {
      if (day) {
        assert.equal(await metric(key).locator('time').getAttribute('datetime'), day);
        assert.equal(await metric(key).locator('time').innerText(), display(day));
      } else {
        assert(await metric(key).isDisabled());
        assert((await metric(key).innerText()).includes('Unconfirmed'));
      }
    }
  }

  async function inspect(label, raw, loggedDay) {
    const item = entry(label);
    const summary = item.locator('.contact-source summary');
    await summary.click();
    const source = item.locator('blockquote');
    await shown(source);
    assert.equal(await source.textContent(), raw);
    assert.equal(await item.locator('time').getAttribute('datetime'), loggedDay);
    return item;
  }

  // Checks 1 and 2. Find the unanswered attempt and the actual commitment.
  await openHistory();
  await dates();
  const callLabel = expected.conversationDirection + ' ' + expected.conversationChannel;
  const callText = callLabel + ' · ' + expected.conversationDay + ' · Spoke with client. ' + expected.promise + '.';
  const call = await inspect(callLabel, callText, expected.callLoggedAt.slice(0, 10));
  assert((await call.innerText()).includes('Party unconfirmed'), 'Do not infer a party tag from old free text');
  if (scenario.seed === 'B') assert.match(await call.innerText(), /11:40\s*PM/);
  await call.scrollIntoViewIfNeeded();
  await capture('communication-promise');
  await btn(panel, 'Set follow-up task for ' + input.client).click();
  const task = page.getByRole('dialog', { name: 'New task' });
  assert.equal(await task.getByLabel('Task matter').inputValue(), input.matterId);
  await btn(task, 'Close task').click();
  await metric('attempted').click();
  const attemptLabel = expected.attemptDirection + ' ' + expected.attemptChannel;
  const outcome = expected.attemptChannel === 'call' ? 'Left voicemail for client.' : 'No client reply.';
  await inspect(attemptLabel, attemptLabel + ' · ' + expected.attemptDay + ' · ' + outcome, expected.attemptDay);
  await capture('communication-attempt');
  await metric('sent').click();
  await inspect('Outbound email', 'Outbound email · ' + expected.carrierDay + ' · Adjuster only. Sent the estimate.', expected.carrierDay);
  const edit = page.locator('.matter-history .history-row').filter({ hasText: 'Internal index updated. No client contact.' });
  await shown(edit);
  assert.equal(await edit.locator('xpath=preceding::time[1]').getAttribute('datetime'), expected.editDay);
  assert.equal(writes().length, 0);

  // Check 3. Record exactly one inbound client text through the normal editor.
  await btn(page, 'Log communication').click();
  const form = page.getByRole('dialog', { name: 'Log communication' });
  await form.getByRole('combobox', { name: 'Channel' }).selectOption('text');
  await form.getByRole('combobox', { name: 'Direction' }).selectOption('Inbound');
  await form.getByLabel('Communication party', { exact: true }).selectOption('Client');
  await form.getByLabel('Actual date').fill(input.replyDay);
  await form.getByLabel('Brief summary (optional)').fill(input.reply);
  const reply = 'Inbound text · ' + input.replyDay + ' · [Client] ' + input.reply;
  assert.equal(await form.locator('.comm-preview p').innerText(), reply);
  assert(await btn(form, 'Save to history').isDisabled());
  await form.getByRole('checkbox').check();
  await capture('communication-preview');
  await btn(form, 'Save to history').click();
  await form.waitFor({ state: 'hidden' });
  await dates(input.replyDay);
  assert.deepEqual(writes().map(c => [c.method, c.table]), [['POST', 'activity_log']]);
  const added = db.activity_log.filter(a => a.summary === reply);
  assert.equal(added.length, 1);
  assert.equal(added[0].matter_id, input.matterId);
  assert.equal(added[0].activity_type, 'note');
  assert.deepEqual(db.activity_log.filter(a => a.id !== added[0].id), base);

  await reload();
  const brief = page.locator('.daily-brief');
  await btn(brief, /^Client calls/).click();
  await btn(brief, /^Not reached/).click();
  await brief.getByLabel('Search brief').fill(input.client);
  const row = brief.locator('.brief-row').filter({ hasText: input.client });
  await shown(row);
  assert((await row.innerText()).includes(display(input.replyDay)));
  assert((await row.innerText()).includes('Inbound text'));
  assert.equal(await row.locator('a[href^="tel:"]').count(), 0);
  await row.locator('.brief-line').click();
  await capture('communication-callback');
  await btn(row, 'Review contact history').click();
  await shown(panel);
  await dates(input.replyDay);
  await metric('clientInbound').click();
  const incoming = await inspect('Inbound text', reply, input.replyDay);
  assert.equal(await incoming.locator('div > span').innerText(), 'Client');
  await incoming.scrollIntoViewIfNeeded();
  await capture('communication-reply');

  // Supplementary timing probes use fresh copies, never the scored rows.
  const scored = db.activity_log;
  try {
    const late = scenario.stamp(0, 8, 15);
    await advance(late);
    db.activity_log = structuredClone(base).map(a => a.matter_id === input.matterId &&
      a.summary.includes(expected.conversationDay) ? { ...a, created_at: late } : a).reverse();
    await reload();
    await openHistory();
    await dates();
    await inspect(callLabel, callText, scenario.today);
    await capture('supplement-delayed-conversation');
    for (const reverse of [false, true]) {
      const rows = structuredClone(base);
      rows.push({ id: scenario.uid(997), matter_id: input.matterId, activity_type: 'note',
        summary: 'Inbound text · ' + expected.attemptDay + ' · [Client] Same-day update',
        created_at: scenario.stamp(-3, reverse ? 9 : 18) });
      db.activity_log = reverse ? rows.reverse() : rows;
      await reload();
      await openHistory();
      await dates(expected.attemptDay);
      await metric('attempted').click();
      assert.match(await report.innerText(), /Their order is unknown/);
      assert.equal(await entry('Inbound text').count(), 1);
      assert.equal(await entry(attemptLabel).count(), 1);
      await report.scrollIntoViewIfNeeded();
      await capture('supplement-same-day-' + (reverse ? 'reversed' : 'original'));
    }
  } finally {
    db.activity_log = scored;
  }
  await reload();
  await openHistory();
  await dates(input.replyDay);
  await metric('clientInbound').click();
  await report.scrollIntoViewIfNeeded();
  assert.equal(writes().length, 1);
};
