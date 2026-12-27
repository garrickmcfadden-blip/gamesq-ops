const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCallPlan, callNoteSections, requiresContactReview, preferenceEntry } = require('../lib/call-plan');
const { localDay } = require('../lib/calendar-day');
const { buildBrief, touchText } = require('../lib/daily-brief');
const { SEEDS, makeScenario, toWorkspace } = require('./scenarios/seeds.cjs');

for (const seed of SEEDS) {
  test('call preparation ' + seed + ' preserves original instructions, promise, visit evidence and the open bill', () => {
    const { db, jobs, today } = makeScenario(seed);
    const { input, expected } = jobs.followUp;
    const data = toWorkspace(db);
    const matter = data.matters.find(m => m.id === input.matterId);
    const plan = buildCallPlan(matter, data, today);
    assert.equal(plan.review, true);
    assert.equal(plan.preference, undefined, 'Text in a note cannot set a preference');
    const source = plan.notes.find(note => note.contact);
    assert.equal(source.promise, true);
    assert(source.body.includes(expected.preference));
    assert(source.body.includes(expected.promise));
    const original = matter.notes.find(note => note.id === source.id);
    assert.equal(source.body, original.body);
    const parts = callNoteSections(source.body);
    assert.equal(parts.flatMap(p => p.lines).map(line => line.text).join(''), source.body);
    assert.equal(parts.length, 2);
    assert.equal(parts[0].promise, false);
    assert.equal(parts[0].lines.filter(line => line.contact).map(line => line.text).join('').trim(), expected.preference);
    assert.equal(parts[1].promise, true);
    assert.deepEqual(parts[1].lines.map(line => line.text.trim()), ['Promised for Friday ' + today + '.', expected.promise + '.']);
    assert.equal(source.day, localDay(original.createdAt));
    assert.notEqual(source.day, today, 'The note date is independent of the date in its original wording');
    const providerNote = plan.notes.find(note => note.body.includes(expected.provider));
    assert(providerNote.body.includes('missed visit on ' + expected.missedDay));
    assert(providerNote.body.includes(expected.nextVisitDay + ' is still scheduled'));
    assert.deepEqual(plan.requests.map(row => [row.id, row.waitingOn, row.subject]),
      [[expected.waitingId, expected.provider, expected.missing]]);
    data.activity.unshift({ id: 'attempt', matterId: matter.id, type: 'note', createdAt: input.attemptAt,
      summary: touchText('attempted', today) });
    const [row] = buildBrief([matter], data.milestones, data.activity, data.tasks, today, 21);
    assert.equal(row.history.attempted, expected.attemptDay);
    assert.equal(row.history.reached, expected.lastReached);
    assert.equal(row.care.scheduled, expected.nextVisitDay);
    assert.equal(row.care.completed, undefined);
    data.tasks.push({ id: 'assignment', matterId: matter.id, owner: input.owner, status: 'open',
      title: input.taskTitle, due: input.dueDay + 'T09:00:00' });
    const updated = buildCallPlan(matter, data, today);
    assert.deepEqual(updated.delegated, [{ id: 'assignment', day: input.dueDay, title: input.taskTitle }]);
    assert.deepEqual(updated.requests, plan.requests);
    assert.deepEqual(updated.notes, plan.notes);
  });
}

const today = '2027-01-10';
const matter = { id: 'demo', stage: 'Treatment', status: 'Active', notes: [] };
const note = (id, body, day = today) => ({ id, matterId: matter.id, body, createdAt: day });
const sources = { activity: [], tasks: [], waitingOn: [] };
const inspect = activity => buildCallPlan(matter, { ...sources, activity }, today);

test('quote styling keeps text and order exactly, without inventing or interpreting a promised date', () => {
  for (const body of [
    'Ask about the concert.  No calls after 5.\nCall only on Friday.',
    'Promised for next week?\r\n  Ask about choir.\n\nFollow the original file instructions.  ',
    '  No texts. Ask about the recital!  Remember to ask about parking.',
    'No promise was made. The note mentions 2027-15-03. Check history.',
    'Ask about the recital.\nCall after 3 only.\tPromised to call again.',
    'An ordinary note without instructions.',
  ]) {
    const sections = callNoteSections(body);
    assert.equal(sections.flatMap(s => s.lines).map(l => l.text).join(''), body);
  }
  const plain = callNoteSections('Approved for Friday 2027-01-08.');
  assert.equal(plain[0].promise, false);
  assert.equal(plain[0].lines[0].contact, false);
});

test('mixed or cross-sentence contact instructions stay inside the caution', () => {
  const single = callNoteSections('Promised to call after 4 PM only.');
  assert.equal(single.length, 1);
  assert.equal(single[0].promise, false);
  assert.equal(single[0].lines[0].contact, true);
  const body = 'Phone. Only after 4 PM. Ask about the recital.';
  const split = callNoteSections(body);
  assert.deepEqual(split, [{ promise: false, lines: [{ text: body, contact: false }] }]);
  const file = { ...matter, notes: [note('example', body)] };
  assert.equal(requiresContactReview(file, [], today), true);
  assert.equal(buildCallPlan(file, sources, today).preference, undefined);
});

test('preserves older promises and channel cautions without copying other cases or optimistic notes', () => {
  const contact = note('a', 'Please do not leave voicemail.', '2026-12-01');
  const promise = note('b', 'Promised to ask about the recital.', '2026-12-02');
  const recent = [1, 2, 3, 4].map(i => note(String(i), 'Changed the file index'));
  const file = { ...matter, notes: [
    ...recent, contact, promise, { ...note('other', 'Do not text'), matterId: 'other' }, note('note-temp', 'No calls'),
  ] };
  const plan = buildCallPlan(file, sources, today);
  assert.equal(plan.notes[0].body, contact.body);
  assert.equal(plan.notes[1].body, promise.body);
  assert.equal(plan.otherNotes, 3);
  assert(!JSON.stringify(plan.notes).includes('No calls'));
  assert(!JSON.stringify(plan.notes).includes('Do not text'));
  assert.equal(requiresContactReview({ ...file, notes: recent }, [], today), false);
  assert.equal(requiresContactReview(file, [], today), true);
  assert.equal(requiresContactReview({ ...file, id: 'different' }, [], today), false);
});

test('a preference save is a shared fixed label with an optional time, independent of all contact dates', () => {
  const entry = preferenceEntry(matter, 'phone', '16:00', today);
  assert.deepEqual(entry, { matterId: 'demo', type: 'note', summary: 'Contact preference · Calls only · After 16:00 · Saved 2027-01-10' });
  for (const [kind, time] of [
    ['', ''], ['call the clinic', ''], ['constructor', ''], ['phone', '24:00'], ['phone', '16:63'],
    ['phone', '16:00 · private text'], ['noCalls', '12:00'], ['hold', 'extra'],
  ]) assert.equal(preferenceEntry(matter, kind, time, today), undefined);
  assert.equal(preferenceEntry({ ...matter, archived: true }, 'phone', '', today), undefined);
  assert.equal(preferenceEntry(matter, 'phone', '', '2027-02-29'), undefined);
  const saved = { ...entry, id: 'stored', createdAt: today + 'T16:42:00' };
  const plan = inspect([saved]);
  assert.equal(plan.preference.kind, 'phone');
  assert.equal(plan.preference.after, '16:00');
  assert.equal(plan.review, true, 'Time alone never authorizes a shortcut call');
  assert.equal(plan.unclear, false);
  const [row] = buildBrief([matter], [], [saved], [], today, 21);
  assert.deepEqual(row.history, {});
  assert.equal(row.care.alert, 'unknown');
});

test('unconfirmed, unrelated and contradictory instructions cannot determine a current contact method', () => {
  const phone = { ...preferenceEntry(matter, 'phone', '', today), id: 'a', createdAt: today + 'T08:00:00' };
  const hold = { ...preferenceEntry(matter, 'hold', '', today), id: 'b', createdAt: today + 'T09:00:00' };
  assert.equal(inspect([phone, hold]).preference.kind, 'hold');
  assert.deepEqual(inspect([phone, hold]), inspect([hold, phone]));
  assert.equal(inspect([{ ...phone, id: 'activity-pending' }, { ...phone, matterId: 'other' }]).review, false);
  for (const update of [
    { ...phone, createdAt: hold.createdAt }, { ...phone, summary: phone.summary + ' · Extra' },
    { ...phone, createdAt: '2027-02-30' }, { ...phone, createdAt: '2027-01-11' },
  ]) {
    const result = inspect([update, hold]);
    assert.equal(result.unclear, true);
    assert.equal(result.review, true);
    assert.equal(result.preference, undefined);
  }
});
