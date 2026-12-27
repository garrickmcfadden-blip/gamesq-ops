'use strict';

// Unscored supplements to BENCHMARK-PROTOCOL.md. Use the fictional build in README.md.
process.env.TZ = 'America/Phoenix';
const assert = require('node:assert/strict');
const { run } = require('./smoke.cjs');
const { makeScenario, SEEDS } = require('../scenarios/seeds.cjs');
const sizes = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };
const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' });
const navigate = (page, name) => button(page.locator('.workspace-navigation'), name).click();
const writes = calls => calls.filter(c => c.method !== 'GET');
const display = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US',
  { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

async function openFile(page, client, section) {
  await button(page, 'Search workspace').click();
  const search = page.getByRole('dialog', { name: 'Search workspace' });
  await search.getByRole('combobox').fill(client);
  await search.getByRole('option').filter({ hasText: client }).first().click();
  assert.equal(await page.locator('#matter-workspace-title').innerText(), client);
  await button(page.locator('.workspace-matter-nav'), section).click();
}

async function communication(page, channel, direction, day, note) {
  await button(page, 'Log communication').click();
  const form = page.getByRole('dialog', { name: 'Log communication' });
  await form.getByLabel('Channel').selectOption(channel);
  await form.getByLabel('Direction').selectOption(direction);
  await form.getByLabel('Communication party').selectOption('Client');
  await form.getByLabel('Actual date').fill(day);
  await form.getByLabel('Brief summary (optional)').fill(note);
  await form.getByRole('checkbox').check();
  await button(form, 'Save to history').click();
  await form.waitFor({ state: 'hidden' });
  return direction + ' ' + channel + ' · ' + day + ' · [Client] ' + note;
}

async function outcome(page, client, kind, day) {
  await navigate(page, 'Today');
  const brief = page.locator('.daily-brief');
  await button(brief, /^All open/).click();
  await brief.getByLabel('Search brief').fill(client);
  const row = brief.locator('.brief-row').filter({ hasText: client });
  await row.locator('.brief-line').click();
  await row.getByLabel('Activity to record').selectOption(kind);
  await row.getByLabel('Actual date').fill(day);
  await button(row, 'Log activity').click();
  const label = kind === 'reached' ? 'Client conversation completed' : 'Client contact attempted';
  await brief.getByText(client + ' · ' + label + ' on ' + display(day) + '. Saved to activity.').waitFor();
  return label + ' · ' + day;
}

async function contacts(scenario, viewport, variant) {
  const { db, stamp, today, jobs } = scenario;
  const { input, expected } = jobs.communication;
  const { client, matterId } = input;
  const { conversationDay, attemptDay, attemptChannel, promise } = expected;
  const delayed = variant === 'delayed';
  // Start just before Thursday's backfill. Exclude Friday-only log entries from this copy.
  const now = delayed ? stamp(-1, 23, 30) : scenario.now;
  const existing = row => Date.parse(row.created_at) <= Date.parse(now);
  const replaceDay = delayed ? conversationDay : attemptDay;
  const replace = row => row.matter_id === matterId && row.summary.includes(replaceDay);
  assert.equal(db.activity_log.filter(replace).length, 2);
  db.activity_log = db.activity_log.filter(row => existing(row) && !replace(row));
  db.matter_notes = db.matter_notes.filter(existing);
  const before = structuredClone(db);
  const attemptNote = attemptChannel === 'call' ? 'Left voicemail for client.' : 'No client reply.';
  const callNote = 'Spoke with client. ' + promise + '.';

  await run(async ({ page, advance, calls, backend }) => {
    const panel = page.getByRole('region', { name: 'Contact timeline' });
    const metric = key => panel.locator('[data-kind="' + key + '"]');
    const report = panel.locator('.contact-report');
    const history = () => openFile(page, client, 'History');
    const added = [];
    async function save(instant, action) {
      await advance(instant);
      const summary = await action();
      const row = db.activity_log[0];
      assert.equal(row.summary, summary);
      assert.equal(row.matter_id, matterId);
      assert.equal(Date.parse(row.created_at), Date.parse(instant));
      added.unshift(row);
    }
    if (delayed) {
      await history();
      assert(await metric('reached').isDisabled());
      assert.equal(await metric('attempted').locator('time').getAttribute('datetime'), attemptDay);
      await save(stamp(-1, 23, 40), () => communication(page, 'call', 'Inbound', conversationDay, callNote));
      assert(await metric('reached').isDisabled(), 'A call log alone does not mark a conversation complete');
      await save(stamp(-1, 23, 41), () => outcome(page, client, 'reached', conversationDay));
      assert.equal(added[1].created_at.slice(0, 10), today, 'Thursday night in Phoenix is Friday UTC');
      await advance(scenario.now);
    } else {
      // Swap the real saves in independent sessions, keeping both reported days identical.
      const text = () => communication(page, 'text', 'Inbound', attemptDay, input.reply);
      const attempt = () => communication(page, attemptChannel, 'Outbound', attemptDay, attemptNote);
      await history();
      if (variant === 'text-first') await save(stamp(0, 8, 10), text);
      await save(stamp(0, 8, 15), attempt);
      await save(stamp(0, 8, 16), () => outcome(page, client, 'attempted', attemptDay));
      if (variant === 'attempt-first') {
        await history();
        await save(stamp(0, 8, 20), text);
      }
    }

    async function inspectSource(label, raw, day) {
      const entry = report.getByRole('listitem').filter({ has: page.getByText(label, { exact: true }) });
      await entry.locator('summary').click();
      assert.equal(await entry.locator('blockquote').innerText(), raw);
      assert.equal(await entry.locator('time').getAttribute('datetime'), day);
      return entry;
    }
    for (const reversed of [false, true]) {
      // The fixture returns rows in array order. Check the response itself on both reloads.
      if (reversed) db.activity_log.reverse();
      const fetched = page.waitForResponse(r => r.url().startsWith(backend + '/rest/v1/activity_log?') &&
        r.request().method() === 'GET');
      await page.reload({ waitUntil: 'domcontentloaded' });
      const rows = await (await fetched).json();
      assert.deepEqual(rows.map(row => row.id), db.activity_log.map(row => row.id));
      await history();
      for (const [key, day] of [['reached', conversationDay], ['attempted', attemptDay],
        ['clientInbound', delayed ? conversationDay : attemptDay]]) {
        const date = metric(key).locator('time');
        assert.equal(await date.getAttribute('datetime'), day);
        assert.equal(await date.innerText(), display(day));
      }
      await metric('reached').click();
      const call = await inspectSource('Inbound call', 'Inbound call · ' + conversationDay + ' · ' +
        (delayed ? '[Client] ' : '') + callNote, delayed ? scenario.date(-1) : expected.callLoggedAt.slice(0, 10));
      assert((await call.locator('div > p').first().innerText()).includes(promise));
      if (delayed) assert.match(await call.locator('time').innerText(), /11:40\s*PM/);
      await metric('attempted').click();
      assert.equal(await report.locator('h5 time').getAttribute('datetime'), attemptDay);
      const label = 'Outbound ' + attemptChannel;
      await inspectSource(label, label + ' · ' + attemptDay + ' · ' + (delayed ? '' : '[Client] ') + attemptNote,
        delayed ? attemptDay : today);
      if (!delayed) {
        assert.match(await report.locator('.contact-warning').innerText(), /Their order is unknown/);
        assert.equal(await report.getByText('Client conversation completed', { exact: true }).count(), 0);
        await inspectSource('Inbound text', 'Inbound text · ' + attemptDay + ' · [Client] ' + input.reply, today);
      }
    }
    assert.deepEqual(writes(calls).map(c => [c.method, c.table]), added.map(() => ['POST', 'activity_log']));
    before.activity_log = [...added, ...before.activity_log].reverse();
    assert.deepEqual(db, before);
  }, { db, now, team: true, context: { viewport } });
}

async function agenda(scenario, viewport, blocked) {
  const { db, now, today, stamp, jobs } = scenario;
  const { eventId } = jobs.triage.input;
  const { eventClient, eventTitle, eventMatterId } = jobs.triage.expected;
  const expected = structuredClone(db);
  const updated = new Date(stamp(0, 9, 15)).toISOString();
  expected.events.find(row => row.id === eventId).starts_at = updated;
  let deny = false, denied = 0;
  async function intercept({ call, reply }) {
    if (deny && call.method === 'GET' && call.table === 'events') {
      denied++;
      await reply({ message: 'Synthetic event read denied' }, 403);
      return true;
    }
  }
  await run(async ({ page, other, calls }) => {
    const meeting = page.locator('.desk-meeting').filter({ hasText: eventTitle });
    const check = button(page, 'Check team dates');
    const review = page.getByRole('region', { name: 'Team date check' });
    const match = review.getByText(/Agenda matched team data at/);
    const changes = review.locator('.agenda-differences');
    assert.equal(await page.locator('.workspace-account > span').innerText(), 'Garrick');
    assert.equal(await other.locator('.workspace-account > span').innerText(), 'Doug');
    await navigate(page, 'Agenda');
    assert.equal(await meeting.getAttribute('data-day'), today);
    assert((await meeting.innerText()).includes(eventClient));
    assert.match(await meeting.innerText(), /8:45\s*AM/);
    await check.click();
    await match.waitFor();

    await openFile(other, eventClient, 'Dates & records');
    const event = other.locator('.event-row').filter({ hasText: eventTitle });
    await button(event, 'Edit').click();
    assert.equal(await other.getByLabel('Event date').inputValue(), today);
    assert.equal(await other.getByLabel('Event time').inputValue(), '08:45');
    await other.getByLabel('Event time').fill('09:15');
    await button(other, 'Save Event').click();
    await event.getByText(/9:15\s*AM/).waitFor();
    assert.deepEqual(db, expected);
    assert.match(await meeting.innerText(), /8:45\s*AM/);
    if (blocked) {
      deny = true;
      await check.click();
      await review.getByText('Could not verify team dates').waitFor();
      assert.equal(denied, 1);
      assert.equal(await match.count(), 0, 'Discard the earlier match when verification fails');
      assert.equal(await changes.count(), 0);
      deny = false;
    }
    await check.click();
    await review.getByText(/1 difference at/).waitFor();
    assert.equal(await changes.locator('strong').innerText(), 'Changed');
    assert.deepEqual((await changes.locator('p').allInnerTexts()).map(t => t.replace(/\s+/g, ' ')),
      ['This tab · ' + display(today) + ' · 8:45 AM', 'Team · ' + display(today) + ' · 9:15 AM']
        .map(t => t + ' · ' + eventClient + ' · ' + eventTitle));
    assert.match(await meeting.innerText(), /8:45\s*AM/);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await navigate(page, 'Agenda');
    assert.equal(await meeting.getAttribute('data-day'), today);
    assert.match(await meeting.innerText(), /9:15\s*AM/);
    await check.click();
    await match.waitFor();
    assert.deepEqual(writes(calls).map(c => [c.table, c.method]), [['events', 'PATCH']]);
    const query = new URLSearchParams(writes(calls)[0].query);
    assert.equal(query.get('id'), 'eq.' + eventId);
    assert.equal(query.get('matter_id'), 'eq.' + eventMatterId);
    assert.deepEqual(db, expected);
  }, { db, now, team: true, intercept, context: { viewport } });
}

(async () => {
  const variants = ['delayed', 'text-first', 'attempt-first', 'agenda', 'agenda-blocked'];
  const failures = [];
  for (const seed of SEEDS) for (const [device, viewport] of Object.entries(sizes)) for (const variant of variants) {
    const name = [seed, device, variant].join(' ');
    const scenario = makeScenario(seed);
    try {
      if (variant.startsWith('agenda')) await agenda(scenario, viewport, variant === 'agenda-blocked');
      else await contacts(scenario, viewport, variant);
      console.log('PASS', name);
    } catch (error) {
      failures.push(name);
      console.error('FAIL', name, error);
    }
  }
  if (failures.length) throw Error('Failed timing rehearsals: ' + failures.join(', '));
})().catch(error => { console.error(error); process.exitCode = 1; });
