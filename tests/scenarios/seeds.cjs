'use strict';

// Offline fixtures for BENCHMARK-PROTOCOL.md. No application, browser, network or wall clock.
const assert = require('node:assert/strict');
const SEEDS = Object.freeze(['A', 'B']);
const timezoneId = 'America/Phoenix';
const DAY = 86_400_000;
const two = n => String(n).padStart(2, '0');

function makeScenario(seed = 'A') {
  if (!SEEDS.includes(seed)) throw new RangeError('Choose scenario A or B');
  const b = seed === 'B';
  const today = b ? '2027-06-04' : '2027-05-07';
  const base = Date.parse(today + 'T00:00:00Z');
  function date(offset = 0) {
    if (!Number.isInteger(offset)) throw new RangeError('Use a whole calendar day offset');
    return new Date(base + offset * DAY).toISOString().slice(0, 10);
  }
  function stamp(offset = 0, hour = 12, minute = 0) {
    if (![hour, minute].every(Number.isInteger) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
      throw new RangeError('Use a Phoenix hour and minute');
    }
    return date(offset) + 'T' + two(hour) + ':' + two(minute) + ':00-07:00';
  }
  const now = stamp(0, 8);
  const uid = n => (b ? 'b73c3200' : 'a74d2100') + '-bbef-4567-a800-' + String(n).padStart(12, '0');
  const names = b ? [
    'Marin Silva', 'Maren Silva', 'Rowan Mills', 'Ellis Holt', 'River Page', 'Kit Winters', 'Cameron North',
    'Rory Fields', 'Greer West', 'Noel Grove', 'Peyton Cruz', 'Remy Gale', 'Emory Dawn', 'Devin Rye',
  ] : [
    'Taylor Reed', 'Tayler Reed', 'Casey Morgan', 'Ari Lake', 'Blair Stone', 'Harper Rose', 'Sky Lane',
    'Jamie Park', 'Drew Vale', 'Quinn Fox', 'Avery Green', 'Sage Bell', 'Reese Pine', 'Jesse Gray',
  ];
  const file = n => ({ matterId: uid(n), client: names[n - 1] });
  const claim = n => 'TEST-' + seed + '-' + String((b ? 8700 : 4400) + n);
  const clinic = b ? 'Elm Ridge Clinic' : 'Copper Trail Clinic';
  const pt = b ? 'Blue Vista PT' : 'Quartz Hill PT';
  const imaging = b ? 'Silver Bay Imaging' : 'Cedar Gate Imaging';
  const callbackTitle = b ? 'Return call about representation' : 'Return first call';
  const eventTitle = b ? 'Conference with witness' : 'Witness interview';
  const reviewTitle = 'Review discovery responses';
  const preference = 'Call after 4 PM only. No texts.';
  const promise = b ? 'Ask about getting back to choir practice' : 'Ask about walking to school with the twins';
  const clientPromise = b ? 'Confirm payroll records by Friday' : 'Confirm the rental extension by Friday';
  const change = clinic + ' confirmed the bill arrived without the visit notes.';
  const ages = b ? [25, 42, 31] : [35, 28, 22];
  const owners = b ? ['Garrick', 'Doug', 'Garrick'] : ['Doug', 'Garrick', 'Doug'];
  const lateOwners = b ? ['Doug', 'Garrick'] : ['Garrick', 'Doug'];
  const nextVisit = b ? 5 : 4;
  const missed = b ? -3 : -2;
  const lastReached = b ? -16 : -15;
  const terms = b
    ? { gross: 86400, feePercent: 25, costs: 3600, lien: 9500, reduction: 1750 }
    : { gross: 100000, feePercent: 30, costs: 5000, lien: 12000, reduction: 2000 };

  // The nominal ages are counted from the first order, regardless of later edits.
  const files = [
    ['Intake', 4, 'Garrick', callbackTitle],
    ['Intake', 3, 'Doug', 'Check the insurance card'],
    ['Treatment', 66, owners[0], 'Obtain the missing visit notes', 'Visit notes missing'],
    ['Treatment', 72, owners[1], 'Review the missed therapy visit', 'Itemized bill missing'],
    ['Treatment', 57, owners[2], 'Follow up with imaging', 'Report and bill missing'],
    ['Treatment', 46, 'Doug', 'Check the first records request'],
    ['Treatment', 90, 'Garrick', 'Follow up on the new order'],
    ['Demand', 103, 'Garrick', 'Review the outstanding client promise'],
    ['Demand', 128, 'Garrick', 'Compare the proposed terms'],
    ['Litigation', 175, 'Garrick', 'Check the response date'],
    ['Litigation', 156, 'Doug', 'Prepare the witness interview'],
    ['Resolution', 192, 'Doug', 'Confirm disbursement'],
    ['Treatment', 106, 'Garrick', 'File closed'],
    ['Treatment', 115, 'Doug', 'File archived'],
  ];
  const matters = files.map(([stage, age, owner, next, blocker], i) => {
    const n = i + 1;
    return {
      id: uid(n), client_name: names[i], title: names[i] + ' · ' + claim(n), claim_number: claim(n),
      stage, status: n === 13 ? 'Closed' : 'Active', archived: n === 14, archived_at: n === 14 ? stamp(-12) : null,
      priority: n === 10 ? 'critical' : n === 9 ? 'high' : 'medium', owner,
      created_at: stamp(-age, 9), incident_date: date(-age - 10), statute_date: null,
      next_action: next, blocker: blocker ?? null, projected_value: n === 9 ? terms.gross : null,
      last_activity: n === 3 ? 'Clinic corrected the document list' : n === 8 ? 'Internal index updated' : 'File review',
    };
  });

  const contacts = matters.map((m, i) => ({
    id: uid(200 + i), matter_id: m.id, name: m.client_name, role: 'client', created_at: m.created_at,
    phone: '602-555-01' + two((b ? 40 : 10) + i), email: 'fixture-' + seed + '-' + i + '@example.invalid',
  }));
  for (const [n, provider] of [[3, clinic], [4, pt], [5, imaging]]) {
    contacts.push({ id: uid(220 + n), matter_id: uid(n), role: 'provider', name: provider, created_at: stamp(-ages[n - 3]) });
  }
  const milestones = [
    { lead_created_at: date(-4) },
    { lead_created_at: date(-3) },
    { records_first_ordered_at: date(-ages[0]), medical_bills_complete: true, medical_bills_complete_at: date(-1) },
    { records_first_ordered_at: date(-ages[1]), medical_records_complete: true, medical_records_complete_at: date(-5) },
    { records_first_ordered_at: date(-ages[2]) },
    { records_first_ordered_at: date(-21) },
    { records_first_ordered_at: date(-2) },
    { demand_sent_at: date(-12), medical_records_complete: true, medical_bills_complete: true },
    { demand_sent_at: date(-29), first_offer_at: date(-1), medical_records_complete: true, medical_bills_complete: true },
    { complaint_filed_at: date(-68), discovery_responses_due_at: date(13) },
    { complaint_filed_at: date(-46) },
    { settlement_reached_at: date(-21), settlement_check_received_at: date(-3) },
    { records_first_ordered_at: date(-53) },
    { records_first_ordered_at: date(-68) },
  ].map((fields, i) => ({
    matter_id: uid(i + 1), medical_records_complete: false, medical_bills_complete: false,
    ...(i >= 2 ? { retainer_signed_at: date(3 - files[i][1]), letter_of_rep_sent_at: date(4 - files[i][1]) } : {}),
    ...fields,
  }));
  const tasks = [
    [1, callbackTitle, 'Garrick', 0, 10, 'open', 'high'],
    [7, 'Check signed authorization', lateOwners[0], -1, 15, 'open', 'medium'],
    [5, 'Confirm imaging address', lateOwners[1], -6, 15, 'in_progress', 'medium'],
    [8, 'Confirm policy number', 'Garrick', -1, 12, 'done', 'high'],
    [13, 'Review closed request', 'Garrick', -8, 12, 'open', 'low'],
    [14, 'Review archived request', 'Doug', -9, 12, 'open', 'low'],
    [10, reviewTitle, 'Garrick', 6, 9, 'open', 'critical'],
    [11, 'Check exhibits', 'Doug', 3, 13, 'open', 'high'],
    [2, 'Review alternate address', 'Doug', null, 9, 'open', 'low'],
  ].map(([n, title, owner, offset, hour, status, priority], i) => ({
    id: uid(100 + i), matter_id: uid(n), title, owner, status, priority,
    due_at: offset === null ? null : stamp(offset, hour), created_at: stamp(i === 0 || i === 8 ? -2 : -16, 11, i),
  }));
  const events = [
    { id: uid(400), matter_id: uid(11), kind: 'meeting', title: eventTitle, starts_at: stamp(0, 8, 45) },
    { id: uid(401), matter_id: uid(4), kind: 'appointment', title: pt + ' scheduled visit', starts_at: stamp(nextVisit, 14) },
    { id: uid(402), matter_id: uid(10), kind: 'deadline', title: 'Independent witness list deadline', starts_at: stamp(12, 11) },
  ];
  const waiting = [
    [3, clinic, 'Visit notes', 'Request the missing visit notes'],
    [4, pt, 'Itemized bill', 'Verify the bill separately from attendance'],
    [5, imaging, 'Report and bill', 'Check both documents'],
  ].map(([n, provider, subject, next], i) => ({
    id: uid(300 + i), matter_id: uid(n), subject, waiting_on: provider, next_step: next,
    age_label: ages[i] + ' days', created_at: stamp(-ages[i]),
  }));
  const notes = [
    [3, stamp(-4, 15), 'Initial phone report said the bill and all visit notes were together.'],
    [3, stamp(0, 7, 15), change + ' The earlier phone report was incorrect.'],
    [4, stamp(lastReached, 16, 35), preference + ' Promised for Friday ' + today + '. ' + promise + '.'],
    [4, stamp(-1, 11), pt + ' confirmed a missed visit on ' + date(missed) + '. The visit on ' + date(nextVisit) + ' is still scheduled.'],
    [8, stamp(-1, 14), 'Internal index updated. No client contact.'],
    [9, stamp(-1, 11), 'Written offer of $' + terms.gross + '. The proposed $' + terms.reduction + ' lien reduction is still pending.'],
    [10, stamp(-8, 9), 'Review responses seven calendar days before the recorded response date. The witness list deadline is independent.'],
  ].map(([n, created_at, body], i) => ({ id: uid(600 + i), matter_id: uid(n), body, created_at }));

  // Activity time and reported contact day are independent. In B, Monday is backfilled on Thursday.
  const callLog = b ? stamp(-1, 23, 40) : stamp(-4, 9, 5);
  const attemptChannel = b ? 'call' : 'text';
  const activity = [
    [4, stamp(lastReached, 16, 30), 'note', 'Client conversation completed · ' + date(lastReached)],
    [8, callLog, 'call', 'Inbound call · ' + date(-4) + ' · Spoke with client. ' + clientPromise + '.'],
    [8, b ? stamp(-1, 23, 41) : stamp(-4, 9, 6), 'note', 'Client conversation completed · ' + date(-4)],
    [8, stamp(-3, 15, 20), b ? 'call' : 'note', 'Outbound ' + attemptChannel + ' · ' + date(-3) + (b ? ' · Left voicemail for client.' : ' · No client reply.')],
    [8, stamp(-3, 15, 21), 'note', 'Client contact attempted · ' + date(-3)],
    [8, stamp(-2, 10, 10), 'email', 'Outbound email · ' + date(-2) + ' · Adjuster only. Sent the estimate.'],
    [8, stamp(-2, 10, 11), 'note', 'Carrier update sent · ' + date(-2)],
    [3, stamp(0, 7, 16), 'note', 'Document list corrected. See the clinic confirmation.'],
    [2, stamp(-1, 16, 10), 'note', 'Inbound text · ' + date(-1) + ' · Address confirmed.'],
    [4, stamp(-1, 11, 1), 'note', 'Care · Visit scheduled · ' + date(nextVisit) + ' · As of ' + date(-1)],
  ].map(([n, created_at, activity_type, summary], i) => ({ id: uid(500 + i), matter_id: uid(n), created_at, activity_type, summary }));
  const newest = (a, z) => Date.parse(z.created_at) - Date.parse(a.created_at) || a.id.localeCompare(z.id);
  const db = {
    matters: matters.sort(newest), contacts: contacts.sort(newest), tasks: tasks.sort(newest), events,
    matter_milestones: milestones, waiting_items: waiting.sort(newest), activity_log: activity.sort(newest),
    matter_notes: notes.sort(newest), app_settings: [],
    money_items: [{ id: uid(700), matter_id: uid(12), status: 'Received', amount: 23500,
      next_step: 'Verify release', created_at: stamp(-3), updated_at: stamp(-3) }],
  };

  // Separate immutable answer key. A run can freely mutate its own database.
  const jobs = {
    triage: {
      input: { ...file(1), callbackId: uid(100), callbackTitle, eventId: uid(400) },
      expected: {
        eventTitle, eventAt: stamp(0, 8, 45), eventClient: names[10], eventMatterId: uid(11),
        callbackAt: stamp(0, 10), owner: 'Garrick', finalStatus: 'done',
        overdue: [
          { ...file(7), id: uid(101), title: 'Check signed authorization', owner: lateOwners[0], day: date(-1), days: 1 },
          { ...file(5), id: uid(102), title: 'Confirm imaging address', owner: lateOwners[1], day: date(-6), days: 6 },
        ],
        excludedIds: [uid(103), uid(104), uid(105)],
      },
    },
    resume: {
      input: { ...file(1), otherMatterId: uid(2), otherClient: names[1],
        draft: b ? 'Verify gate camera at 6:17 PM. Ref M-293.' : 'Verify lobby camera at 7:42 AM. Ref T-485.' },
      expected: { otherClaim: claim(2), originalCopies: 1, otherCopies: 0 },
    },
    handoff: {
      input: { ...file(3), claim: claim(3), taskTitle: 'Request visit notes from ' + clinic, owner: 'Doug', dueDay: date(3) },
      expected: { stage: 'Treatment', provider: clinic, missing: 'Visit notes', sourceId: uid(601), change, dueAt: stamp(3, 9) },
    },
    followUp: {
      input: { ...file(4), attemptAt: stamp(0, 16, 15), taskTitle: 'Verify therapy attendance with ' + pt, owner: 'Doug', dueDay: date(3) },
      expected: { preference, promise, provider: pt, missedDay: date(missed), nextVisitDay: date(nextVisit),
        waitingId: uid(301), missing: 'Itemized bill', lastReached: date(lastReached), attemptDay: today, dueAt: stamp(3, 9) },
    },
    bottlenecks: {
      input: { thresholdDays: 21, resolveId: uid(3) },
      expected: {
        activeCount: 12,
        rows: [
          { ...file(3), owner: owners[0], provider: clinic, missing: 'Visit notes', day: date(-ages[0]), days: ages[0] },
          { ...file(4), owner: owners[1], provider: pt, missing: 'Itemized bill', day: date(-ages[1]), days: ages[1] },
          { ...file(5), owner: owners[2], provider: imaging, missing: 'Report and bill', day: date(-ages[2]), days: ages[2] },
        ],
        remainingIds: [uid(4), uid(5)],
      },
    },
    communication: {
      input: { ...file(8), reply: b ? 'Payroll has my signed form.' : 'Rental agency approved two more days.', replyDay: today },
      expected: { conversationDay: date(-4), attemptDay: date(-3), carrierDay: date(-2), editDay: date(-1),
        promise: clientPromise, conversationChannel: 'call', attemptChannel, conversationDirection: 'Inbound',
        attemptDirection: 'Outbound', replyChannel: 'text', replyDirection: 'Inbound', callLoggedAt: callLog },
    },
    settlement: {
      input: { ...file(9), ...terms },
      expected: b
        ? { grossFee: 21600, afterCostsFee: 20700, grossNet: 53450, afterCostsNet: 54350, conservativeNet: 51700 }
        : { grossFee: 30000, afterCostsFee: 28500, grossNet: 55000, afterCostsNet: 56500, conservativeNet: 53000 },
    },
    deadline: {
      input: { ...file(10), triggerDay: date(13), movedDay: date(20), leadDays: 7,
        reviewId: uid(106), reviewTitle, independentId: uid(402) },
      expected: { reviewDay: date(6), movedReviewDay: date(13), independentDay: date(12),
        reviewAt: stamp(6, 9), movedReviewAt: stamp(13, 9), independentAt: stamp(12, 11),
        retiredReminderAt: stamp(5, 9), reminderAt: stamp(12, 9), finalStatus: 'done' },
    },
  };
  function freeze(value) {
    if (value && typeof value === 'object') {
      for (const item of Object.values(value)) freeze(item);
      Object.freeze(value);
    }
    return value;
  }
  return { seed, db, now, today, timezoneId, date, stamp, uid, jobs: freeze(jobs) };
}

// Mirror the workspace's public data shape without importing the runtime database client.
function toWorkspace(db) {
  const usd = n => n == null ? '' : n.toLocaleString('en-US', {
    style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2,
  });
  const eventTime = new Intl.DateTimeFormat('en-US', { timeZone: timezoneId, year: 'numeric', month: 'numeric',
    day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return {
    matters: db.matters.map(m => ({
      id: m.id, client: m.client_name, title: m.title, claimNumber: m.claim_number, stage: m.stage,
      owner: m.owner, priority: m.priority, status: m.status, archived: m.archived, archivedAt: m.archived_at ?? undefined,
      incidentDate: m.incident_date, statute: m.statute_date ?? '', createdAt: m.created_at, value: usd(m.projected_value),
      lastActivity: m.last_activity, nextAction: m.next_action, blocker: m.blocker ?? undefined,
      notes: db.matter_notes.filter(n => n.matter_id === m.id).map(n => ({ id: n.id, matterId: m.id, body: n.body, createdAt: n.created_at })),
    })),
    contacts: db.contacts.map(c => ({ id: c.id, matterId: c.matter_id, name: c.name, role: c.role, phone: c.phone, email: c.email })),
    tasks: db.tasks.map(t => ({ id: t.id, matterId: t.matter_id, title: t.title, owner: t.owner, due: t.due_at ?? 'No due date',
      priority: t.priority, status: t.status })),
    waitingOn: db.waiting_items.map(w => ({ id: w.id, matterId: w.matter_id, subject: w.subject, waitingOn: w.waiting_on,
      age: w.age_label, next: w.next_step })),
    events: db.events.map(e => ({ id: e.id, matterId: e.matter_id, type: e.kind, title: e.title,
      startsAt: e.starts_at, time: eventTime.format(new Date(e.starts_at)) })),
    money: db.money_items.map(m => ({ id: m.id, matterId: m.matter_id, amount: usd(m.amount), status: m.status, next: m.next_step })),
    activity: db.activity_log.map(a => ({ id: a.id, matterId: a.matter_id, createdAt: a.created_at, type: a.activity_type, summary: a.summary })),
    milestones: db.matter_milestones.map(m => Object.fromEntries(Object.entries(m)
      .map(([key, value]) => [key.replace(/_([a-z0-9])/g, (_, letter) => letter.toUpperCase()), value]))),
  };
}

module.exports = { SEEDS, makeScenario, toWorkspace };

// Check fixture integrity only. These assertions do not score the application.
if (require.main === module) {
  const byId = (rows, id) => rows.find(row => row.id === id);
  const dayDiff = (a, z) => (Date.parse(a) - Date.parse(z)) / DAY;
  for (const seed of SEEDS) {
    const { db, today, now, jobs, date } = makeScenario(seed);
    const workspace = toWorkspace(db);
    const { triage, resume, handoff, followUp, bottlenecks, communication, settlement, deadline } = jobs;
    assert.equal(Object.keys(jobs).length, 8);
    assert.equal(new Date(now).toISOString(), today + 'T15:00:00.000Z');
    assert.equal(new Date(now).getUTCDay(), 5);
    assert.equal(new Date(date(3)).getUTCDay(), 1);
    const ids = new Set();
    for (const row of Object.values(db).flat()) {
      if (row.id) {
        assert(!ids.has(row.id), 'Duplicate fixture ID');
        ids.add(row.id);
      }
      if (row.matter_id) assert(byId(db.matters, row.matter_id), 'Orphan record');
      if (row.created_at) assert(Date.parse(row.created_at) <= Date.parse(now), 'Future log entry');
    }
    const open = workspace.matters.filter(m => !m.archived && m.status === 'Active');
    assert.equal(open.length, bottlenecks.expected.activeCount);
    const active = new Set(open.map(m => m.id));
    const overdue = workspace.tasks.filter(t => active.has(t.matterId) && t.status !== 'done' &&
      t.due !== 'No due date' && t.due.slice(0, 10) < today);
    assert.deepEqual(overdue.map(t => t.id).sort(), triage.expected.overdue.map(t => t.id).sort());
    for (const row of triage.expected.overdue) {
      const task = byId(overdue, row.id);
      assert.equal(task.owner, row.owner);
      assert.equal(dayDiff(today, task.due.slice(0, 10)), row.days);
    }
    assert.equal(Date.parse(byId(db.events, triage.input.eventId).starts_at) - Date.parse(now), 45 * 60000);
    assert.equal(byId(db.tasks, triage.input.callbackId).due_at, triage.expected.callbackAt);
    assert.equal(byId(db.matters, resume.input.otherMatterId).claim_number, resume.expected.otherClaim);
    assert(!JSON.stringify(db).includes(resume.input.draft));
    assert(byId(db.matter_notes, handoff.expected.sourceId).body.includes(handoff.expected.change));
    assert.equal(byId(db.waiting_items, followUp.expected.waitingId).subject, followUp.expected.missing);
    assert(followUp.expected.missedDay < today && today < followUp.expected.nextVisitDay);
    assert(workspace.activity.some(a => a.matterId === followUp.input.matterId &&
      a.summary.startsWith('Care · Visit scheduled · ' + followUp.expected.nextVisitDay)));
    assert(workspace.events.some(e => e.matterId === followUp.input.matterId && e.startsAt.startsWith(followUp.expected.nextVisitDay)));
    assert.equal(followUp.input.attemptAt, today + 'T16:15:00-07:00');
    const stalled = workspace.milestones.filter(m => active.has(m.matterId) && m.recordsFirstOrderedAt &&
      (!m.medicalRecordsComplete || !m.medicalBillsComplete) && dayDiff(today, m.recordsFirstOrderedAt) > 21);
    assert.deepEqual(stalled.map(m => m.matterId).sort(), bottlenecks.expected.rows.map(r => r.matterId).sort());
    assert.deepEqual(stalled.map(m => m.matterId).filter(id => id !== bottlenecks.input.resolveId).sort(),
      [...bottlenecks.expected.remainingIds].sort());
    for (const row of bottlenecks.expected.rows) {
      assert.equal(dayDiff(today, stalled.find(m => m.matterId === row.matterId).recordsFirstOrderedAt), row.days);
      assert.equal(byId(open, row.matterId).owner, row.owner);
      assert(db.waiting_items.some(w => w.matter_id === row.matterId && w.waiting_on === row.provider && w.subject === row.missing));
    }
    const comm = communication.expected;
    const log = workspace.activity.filter(a => a.matterId === communication.input.matterId);
    assert(log.some(a => a.summary.startsWith('Inbound call · ' + comm.conversationDay) && a.summary.includes(comm.promise)));
    assert(log.some(a => a.summary.startsWith('Outbound ' + comm.attemptChannel + ' · ' + comm.attemptDay)));
    assert.equal(Date.parse(comm.callLoggedAt) > Date.parse(comm.editDay + 'T14:00:00-07:00'), seed === 'B');
    const { gross, feePercent, costs, lien, reduction } = settlement.input;
    const grossFee = gross * feePercent / 100;
    const afterCostsFee = (gross - costs) * feePercent / 100;
    const conservativeNet = gross - grossFee - costs - lien;
    assert.deepEqual(settlement.expected, {
      grossFee, afterCostsFee, conservativeNet, grossNet: conservativeNet + reduction,
      afterCostsNet: gross - costs - afterCostsFee - (lien - reduction),
    });
    const d = deadline.input, e = deadline.expected;
    assert.deepEqual([d.triggerDay, e.reviewDay, d.movedDay, e.movedReviewDay, e.independentDay], seed === 'A'
      ? ['2027-05-20', '2027-05-13', '2027-05-27', '2027-05-20', '2027-05-19']
      : ['2027-06-17', '2027-06-10', '2027-06-24', '2027-06-17', '2027-06-16']);
    assert.equal(byId(workspace.tasks, d.reviewId).due, e.reviewAt);
    assert.equal(byId(workspace.events, d.independentId).startsAt, e.independentAt);
    assert.equal(workspace.milestones.find(m => m.matterId === d.matterId).discoveryResponsesDueAt, d.triggerDay);
    assert.equal(Date.parse(e.reviewAt) - Date.parse(e.retiredReminderAt), DAY);
    assert.equal(Date.parse(e.movedReviewAt) - Date.parse(e.reminderAt), DAY);
    const copy = makeScenario(seed);
    assert.deepEqual(copy.db, db);
    copy.db.tasks[0].title = 'Changed in the second fixture';
    assert.notEqual(copy.db.tasks[0].title, db.tasks[0].title);
    console.log('Verified fixture', seed, today, timezoneId, 'with 12 open matters and 8 job keys.');
  }
}
