const test = require('node:test');
const assert = require('node:assert/strict');
const { careDraft, careReviews } = require('../lib/care-review');
const { buildBrief, clientCallList, touchText } = require('../lib/daily-brief');
const { buildMatterHistory, filterHistory } = require('../lib/matter-history');

const today = '2026-03-15';
const matter = {
  id: 'practice', title: 'Fictional case', client: 'Alex Example', stage: 'Treatment', status: 'Active',
  incidentDate: '2025-12-20', notes: [],
};
const log = (summary, logged = today, extra = {}) => ({
  id: 'saved-' + summary, type: 'note', matterId: matter.id, summary,
  createdAt: logged + 'T12:00:00', ...extra,
});
const review = (activity = [], day = today) => careReviews([matter], [], activity, day).get(matter.id);
const draft = (kind, day, current = review()) => careDraft(matter, current, kind, day, today);
const scheduled = (day, asOf = today) => log('Care · Visit scheduled · ' + day + ' · As of ' + asOf, asOf);
const completed = day => log('Care · Visit completed · ' + day);
const none = day => log('Care · No visit planned · ' + day);
const barrier = day => log('Care · Barrier reported · ' + day);
const addressed = day => log('Care · Barrier addressed · ' + day);

test('only open Treatment matters qualify, independently of evidence collection or ownership', () => {
  const cases = [
    matter, { ...matter, id: 'open', owner: 'Other' }, { ...matter, id: 'paid' }, { ...matter, id: 'settled' },
    { ...matter, id: 'a', archived: true }, { ...matter, id: 'b', status: ' File Closed ' },
    { ...matter, id: 'c', status: 'Declined' }, { ...matter, id: 'd', stage: 'Demand' },
  ];
  const reviews = careReviews(cases, [
    { matterId: 'open', medicalBillsComplete: true, medicalRecordsComplete: true },
    { matterId: 'paid', clientCheckSentAt: today }, { matterId: 'settled', settlementReachedAt: today },
  ], [barrier(today)], today);
  assert.deepEqual([...reviews.keys()], [matter.id, 'open']);
  assert.equal(reviews.get(matter.id).alert, 'barrier');
  assert.equal(reviews.get('open').alert, 'unknown');
  assert.equal(careReviews([matter], [], [], '2026-02-30').size, 0);
});

test('shared entries contain only a fixed label and reviewed calendar dates', () => {
  for (const [kind, day, summary, current] of [
    ['scheduled', '2027-01-02', 'Care · Visit scheduled · 2027-01-02 · As of 2026-03-15'],
    ['completed', today, 'Care · Visit completed · 2026-03-15'],
    ['none', today, 'Care · No visit planned · 2026-03-15'],
    ['barrier', today, 'Care · Barrier reported · 2026-03-15'],
    ['resolved', today, 'Care · Barrier addressed · 2026-03-15', review([barrier(today)])],
  ]) {
    assert.deepEqual(draft(kind, day, current).entry, { type: 'note', matterId: matter.id, summary });
  }
  for (const [kind, day] of [
    ['scheduled', '2026-03-14'], ['completed', '2026-03-16'], ['none', '2026-03-16'], ['barrier', '2026-03-16'],
    ['scheduled', '2026-04-31'], ['completed', '2026-02-29'], ['completed', '2025-12-19'], ['completed', ''],
    ['scheduled', '2026-03-17T00:00:00Z'], ['none', today + ' · Private'], ['custom', today], ['toString', today],
  ]) assert.equal(draft(kind, day).entry, undefined);
  assert(draft('scheduled', '2028-02-29').entry);
  assert(draft('completed', matter.incidentDate).entry);
  assert(draft('scheduled', today).entry);
  assert(!careDraft({ ...matter, id: 'other' }, review(), 'completed', today, today).entry);
  assert(!careDraft({ ...matter, archived: true }, review(), 'completed', today, today).entry);
});

test('malformed, optimistic, unrelated or impossible updates never establish visit history', () => {
  const valid = completed(today);
  const current = review([
    log('Visit completed'), log('Care · Visit scheduled · 2026-03-18'),
    { ...valid, id: 'activity-temp' }, { ...valid, id: '' }, { ...valid, type: 'call' },
    { ...valid, matterId: 'other' }, { ...valid, summary: valid.summary + ' · extra' },
    { ...valid, createdAt: 'invalid' }, { ...valid, createdAt: '2026-03-14' },
    { ...valid, createdAt: '2026-03-16' }, completed('2026-03-16'), completed('2026-02-30'),
    scheduled('2026-03-13', '2026-03-14'), scheduled('2026-09-10', '2026-03-16'),
    completed('2025-12-19'), barrier('2025-12-19'),
  ]);
  assert.equal(current.alert, 'unknown');
  assert.equal(current.completed, undefined);
  assert.equal(current.scheduled, undefined);
  assert.equal(current.day, undefined);
});

test('calendar dates survive a change in viewer time zone without accepting impossible reports', () => {
  const update = { ...barrier(today), createdAt: '2026-03-14T20:30:00Z' };
  assert.equal(review([update]).barrier, today);
  assert.equal(review([{ ...update, createdAt: '2026-03-14T02:30:00Z' }]).alert, 'unknown');
  assert.equal(review([{ ...update, createdAt: today }]).barrier, today);
  assert.equal(review([update], '2026-03-14').alert, 'unknown');
});

test('a plan is distinct from attendance on its date and the next calendar day', () => {
  const plan = scheduled('2026-03-15', '2026-03-12');
  assert.equal(review([plan], '2026-03-14').alert, undefined);
  assert.equal(review([plan]).alert, undefined);
  assert.equal(review([plan]).completed, undefined);
  const past = review([plan], '2026-03-16');
  assert.equal(past.alert, 'confirm');
  assert.equal(past.day, today);
  assert.doesNotMatch(past.label + past.detail, /missed|overdue|stopped|lapsed/i);
  const old = scheduled('2026-03-12', '2026-03-10');
  assert.equal(review([old, completed('2026-03-13')]).alert, 'confirm');
  const confirmed = review([old, completed('2026-03-13'), completed('2026-03-12')]);
  assert.equal(confirmed.alert, undefined);
  assert.equal(confirmed.scheduled, undefined);
  assert.equal(confirmed.completed, '2026-03-13');
  assert(!draft('completed', '2026-03-12', confirmed).entry);
});

test('changed plans use reported dates then saved time, independent of returned order', () => {
  const earlier = scheduled('2026-10-01', '2026-03-12');
  const replacement = scheduled('2026-03-19', '2026-03-13');
  const history = [completed('2026-03-14'), replacement, earlier, none('2026-03-10')];
  assert.equal(review(history).scheduled, '2026-03-19');
  assert.deepEqual(review(history), review(history.slice().reverse()));
  const finalPlan = review([...history, none(today)]);
  assert.equal(finalPlan.scheduled, undefined);
  assert.equal(finalPlan.noVisit, today);
  assert.equal(finalPlan.completed, '2026-03-14');
  assert(!draft('none', today, finalPlan).entry);
  assert(!draft('none', '2026-03-13', finalPlan).entry);
  assert(!draft('scheduled', '2026-03-19', review([scheduled('2026-03-19')])).entry);
  assert(draft('scheduled', '2026-03-19', review([replacement])).entry);
  const later = { ...none(today), createdAt: today + 'T13:00:00' };
  assert.equal(review([later, scheduled('2026-03-17')]).noVisit, today);
});

test('two-week review spans DST, permits unchanged plan confirmation, and never infers treatment need', () => {
  for (const fact of [none('2026-03-01'), completed('2026-03-01'), scheduled('2026-05-01', '2026-03-01')]) {
    const item = { ...fact, createdAt: '2026-03-01T18:00:00' };
    assert.equal(review([item], '2026-03-14').alert, undefined);
    const due = review([item]);
    assert.equal(due.alert, 'stale');
    assert.equal(due.day, '2026-03-01');
    assert.match(due.detail, /14 days/);
  }
  assert.equal(review([none('2026-03-01'), none(today)]).alert, undefined);
  const old = scheduled('2026-05-01', '2026-03-01');
  assert.equal(review([old, scheduled('2026-05-01')]).alert, undefined);
});

test('an obstacle stays open through plan changes, attempts, conversations and visit completion', () => {
  const activity = [
    barrier('2026-03-04'), none('2026-03-05'), scheduled('2026-03-11', '2026-03-10'),
    completed('2026-03-12'), log(touchText('attempted', today)), log(touchText('reached', today)),
  ];
  const open = review(activity);
  assert.equal(open.alert, 'barrier');
  assert.equal(open.scheduled, '2026-03-11');
  assert.equal(open.completed, '2026-03-12');
  assert(!draft('barrier', today, open).entry);
  assert(!draft('resolved', '2026-03-03', open).entry);
  assert(!draft('resolved', '2026-03-16', open).entry);
  const closed = review([...activity, addressed(today)]);
  assert.equal(closed.alert, 'confirm');
  assert(!draft('resolved', today, closed).entry);
  assert(!draft('barrier', '2026-03-13', closed).entry);
  const reopened = { ...barrier(today), createdAt: today + 'T13:00:00' };
  assert.equal(review([...activity, reopened, addressed(today)]).alert, 'barrier');
  const tie = [barrier(today), addressed(today)];
  assert.equal(review(tie).alert, 'barrier');
  assert.deepEqual(review(tie), review(tie.reverse()));
});

test('Today surfaces an unresolved visit or obstacle even during a fresh check-in interval', () => {
  const rows = (...updates) => buildBrief([matter], [], [
    log(touchText('reached', today)), log(touchText('sent', today)), ...updates,
  ], [], today, 21);
  const calls = (...updates) => clientCallList(rows(...updates), 'now', today);
  assert.deepEqual(calls(), []);
  assert.deepEqual(calls(scheduled(today)), []);
  const plan = scheduled('2026-03-14', '2026-03-13');
  for (const [update, alert] of [[plan, 'confirm'], [barrier(today), 'barrier'], [none('2026-03-01'), 'stale']]) {
    const [row] = calls(update);
    assert.equal(row.care.alert, alert);
    assert.equal(row.nextContact, '2026-03-29');
    assert.deepEqual(row.reasons.map(reason => reason.label), [row.care.label]);
  }
  assert.deepEqual(calls(plan, completed('2026-03-14')), []);
  assert.deepEqual(calls(barrier('2026-03-14'), addressed(today)), []);
});

test('visit entries never count as a check-in or a communication', () => {
  const activity = [completed(today), none(today), barrier(today)];
  const [row] = buildBrief([matter], [], activity, [], today, 21);
  assert.equal(row.history.reached, undefined);
  assert.equal(row.nextContact, undefined);
  assert(row.reasons.some(reason => /Verify last client/.test(reason.label)));
  const entries = buildMatterHistory(matter, { activity, events: [], tasks: [], milestones: [] });
  assert.equal(filterHistory(entries, today, '', 'Communications').visible.length, 0);
  assert.equal(filterHistory(entries, today, 'Care', 'Activity').visible.length, 3);
});
