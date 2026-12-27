const test = require('node:test');
const assert = require('node:assert/strict');
const { buildCallPlan, requiresContactReview, preferenceEntry } = require('../lib/call-plan');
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
    assert.equal(source.body, matter.notes.find(note => note.id === source.id).body);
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
