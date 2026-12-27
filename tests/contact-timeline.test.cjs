'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeScenario, SEEDS, toWorkspace } = require('./scenarios/seeds.cjs');
process.env.TZ = 'America/Phoenix';
const { buildContactTimeline } = require('../lib/contact-timeline');
const { communicationEntry } = require('../lib/communication-entry');
const { touchText } = require('../lib/daily-brief');

for (const seed of SEEDS) {
  const scenario = makeScenario(seed);
  const { input, expected } = scenario.jobs.communication;
  const { today, stamp, uid } = scenario;
  const read = entries => buildContactTimeline(entries, input.matterId, today);
  const { activity } = toWorkspace(scenario.db);
  const reply = day => ({
    id: uid(970), createdAt: stamp(0, 8),
    ...communicationEntry(input.matterId, 'text', 'Inbound', day, '[Client] ' + input.reply, today),
  });

  test('contact ' + seed + ' keeps client dates distinct from the carrier and the internal edit', () => {
    const result = read(activity);
    assert.equal(result.valid, true);
    assert.deepEqual(result.latest, { reached: expected.conversationDay, attempted: expected.attemptDay, sent: expected.carrierDay });
    assert.deepEqual(result.days.map(group => group.day), [expected.carrierDay, expected.attemptDay, expected.conversationDay]);
    const [, attempt, conversation] = result.days;
    const call = conversation.entries.find(e => !e.outcome);
    assert.equal(call.label, expected.conversationDirection + ' ' + expected.conversationChannel);
    assert.equal(call.source.createdAt, expected.callLoggedAt);
    assert(call.detail.includes(expected.promise));
    assert.equal(call.party, undefined, 'An old free-text summary has no structured party');
    assert.equal(attempt.entries.find(e => !e.outcome).label, expected.attemptDirection + ' ' + expected.attemptChannel);
    assert.equal(result.review.length, 0);
    assert.deepEqual(read([...activity].reverse()), result);
  });

  test('contact ' + seed + ' preserves the reported day and promise after delayed entry and reversal', () => {
    const delayed = activity.map(row => row.matterId === input.matterId && row.summary.includes(expected.conversationDay)
      ? { ...row, createdAt: stamp(-1, 23, 40) } : row);
    const result = read(delayed);
    assert.deepEqual(result, read([...delayed].reverse()));
    assert.equal(result.latest.reached, expected.conversationDay);
    assert.equal(result.latest.attempted, expected.attemptDay);
    assert(result.days.find(group => group.day === expected.conversationDay).entries.some(e => e.detail?.includes(expected.promise)));
    assert.equal(new Date(stamp(-1, 23, 40)).toISOString().slice(0, 10), today);
  });

  test('contact ' + seed + ' adds an incoming client text independently of the completed conversation', () => {
    const result = read([reply(input.replyDay), ...activity]);
    assert.equal(result.latest.clientInbound, input.replyDay);
    assert.equal(result.latest.reached, expected.conversationDay);
    assert.equal(result.latest.attempted, expected.attemptDay);
    const received = result.days[0].entries[0];
    assert.equal(received.label, expected.replyDirection + ' ' + expected.replyChannel);
    assert.equal(received.party, 'Client');
    assert.equal(received.detail, input.reply);
  });

  test('contact ' + seed + ' makes a same-day attempt and text ambiguous in either fetch and logging order', () => {
    const early = { ...reply(expected.attemptDay), createdAt: stamp(-3, 9) };
    const late = { ...early, createdAt: stamp(-3, 18) };
    for (const text of [early, late]) {
      const rows = [...activity, text];
      const result = read(rows);
      assert.deepEqual(result, read(rows.reverse()));
      assert.equal(result.latest.clientInbound, expected.attemptDay);
      assert.equal(result.latest.attempted, expected.attemptDay);
      assert.equal(result.latest.reached, expected.conversationDay);
      assert.match(result.days.find(group => group.day === expected.attemptDay).warning, /order is unknown/);
    }
  });
}

const today = '2027-05-07';
const row = (id, summary, type = 'note') => ({ id, summary, type, createdAt: today, matterId: 'x' });
const timeline = rows => buildContactTimeline(rows, 'x', today);

test('contact party is explicit and cannot be guessed from body, matching date, channel or direction', () => {
  const entries = [
    row('a', 'Inbound text · ' + today + ' · Message about [Client] receipts'),
    row('b', 'Inbound call · ' + today + ' · [Provider] Called about the client', 'call'),
    row('c', 'Inbound email · ' + today + ' · [Carrier] [Client] attachments', 'email'),
    row('d', 'Inbound text · ' + today + ' · [Other]'),
    row('e', 'Outbound text · ' + today + ' · [Client] Sent'),
    row('f', 'Inbound text · ' + today + ' · [Client]ish'),
    row('g', 'Inbound text · ' + today),
    row('h', touchText('attempted', today)),
  ];
  const result = timeline(entries);
  assert.deepEqual(result.latest, { attempted: today });
  const parties = Object.fromEntries(result.days[0].entries.map(item => [item.source.id, item.party]));
  assert.deepEqual(parties, { a: undefined, b: 'Provider', c: 'Carrier', d: 'Other', e: 'Client', f: undefined, g: undefined, h: 'Client' });
});

test('unparseable and future contact entries stay available for inspection without updating any dates', () => {
  const entries = [
    row('a', 'Call about the estimate', 'call'),
    row('b', 'Inbound email · 2027-02-31', 'email'),
    row('c', 'Client conversation completed · 2027-02-31'),
    row('d', 'Inbound text · 2027-05-08 · [Client] Future'),
    row('e', 'Inbound call · ' + today + ' · [Client] Wrong type', 'email'),
    { ...row('f', touchText('attempted', today)), createdAt: '2027-05-08' },
    row('g', 'Internal update'),
    row('activity-temp', touchText('reached', today)),
    { ...row('other', touchText('reached', today)), matterId: 'y' },
  ];
  const result = timeline(entries);
  assert.deepEqual(result.review.map(item => item.source.id), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(result.latest, {});
  assert.deepEqual(result.days, []);
  assert.equal(buildContactTimeline(entries, 'x', 'bad').valid, false);
  assert.equal(buildContactTimeline(entries, '', today).valid, false);
});

test('a same-day completed conversation and attempt have no implied order', () => {
  const rows = [row('a', touchText('attempted', today)), row('b', touchText('reached', today))];
  const result = timeline(rows);
  assert.match(result.days[0].warning, /order is unknown/);
  assert.deepEqual(result.latest, { attempted: today, reached: today });
  assert.deepEqual(result, timeline(rows.reverse()));
});
