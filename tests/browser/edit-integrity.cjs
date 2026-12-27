'use strict';

// Local synthetic records only. Hold the first write before the mock applies
// it, so a concurrent write can actually overtake it in an unsafe build.
const {run, fixture, uid} = require('./smoke.cjs');
const {setTimeout: delay} = require('node:timers/promises');
const button = (root, name) => root.getByRole('button', {name, exact:true});
const field = (page, name) => page.getByLabel(name, {exact:true});
const section = (page, name) => button(page.locator('.workspace-matter-nav'), name).click();
const write = (call, table) => call.table === table && ['PATCH', 'POST'].includes(call.method);
const row = (db, table) => db[table].find(item => (item.matter_id || item.id) === uid(1));

async function open(page, name) {
  await button(page.locator('.workspace-navigation'), 'Case file').click();
  await page.locator('#matter-workspace-title').filter({hasText:'Avery Lane'}).waitFor();
  await section(page, name);
}

function records() {
  const db = fixture();
  Object.assign(row(db, 'matter_milestones'), {medical_records_complete:false, medical_bills_complete:false});
  return db;
}

const edits = [
  {
    table:'matters', section:'Details', retry:'Retry matter save',
    first: page => field(page, 'Next Action').fill('Request'),
    later: async page => {
      await field(page, 'Next Action').fill('Request clinic records');
      await field(page, 'Blocker').fill('Waiting on visit notes');
    },
    values: async page => [await field(page, 'Next Action').inputValue(), await field(page, 'Blocker').inputValue()],
    stored: item => [item.next_action, item.blocker ?? ''],
    expected:['Request clinic records', 'Waiting on visit notes'], draft:['Request', ''],
  },
  {
    table:'matter_milestones', section:'Dates & records', retry:'Retry milestone save',
    first: page => page.getByRole('checkbox', {name:/All Medical Bills Received/i}).check(),
    later: async page => {
      await page.getByRole('checkbox', {name:/All Medical Bills Received/i}).uncheck();
      await page.getByRole('checkbox', {name:/All Medical Records Received/i}).check();
    },
    values: async page => [
      await page.getByRole('checkbox', {name:/All Medical Bills Received/i}).isChecked(),
      await page.getByRole('checkbox', {name:/All Medical Records Received/i}).isChecked(),
    ],
    stored: item => [item.medical_bills_complete, item.medical_records_complete],
    expected:[false, true], draft:[true, false],
  },
];

async function delayed(edit) {
  let release, held = false;
  const gate = new Promise(resolve => { release = resolve; });
  const intercept = async ({call}) => {
    if (write(call, edit.table) && !held) {
      held = true;
      await gate;
    }
  };
  await run(async ({page, db, assert, calls}) => {
    await open(page, edit.section);
    const writes = () => calls.filter(call => write(call, edit.table));
    let first;
    try {
      const started = page.waitForRequest(req => new URL(req.url()).pathname === '/rest/v1/' + edit.table &&
        ['PATCH', 'POST'].includes(req.method()));
      await edit.first(page);
      first = await started;
      await edit.later(page);
      assert.deepEqual(await edit.values(page), edit.expected, 'Delayed saves must not block further typing');
      // Allow an incorrectly concurrent second write to reach the fake DB.
      // A serialized implementation sends it only after we release the gate.
      await delay(150);
    } finally {
      release();
    }
    await first.response();
    await page.locator('.write-indicator').waitFor({state:'hidden'});
    assert.deepEqual(edit.stored(row(db, edit.table)), edit.expected, 'Last edit and its sibling field must both persist');
    assert(held && writes().length >= 2, 'Exercised separate requests to ' + edit.table);
    assert.deepEqual(await edit.values(page), edit.expected, 'The working copy must agree with the stored result');
    await page.reload({waitUntil:'networkidle'});
    await open(page, edit.section);
    assert.deepEqual(await edit.values(page), edit.expected, 'Reload should read all merged changes');
    console.log('PASS later edits survive a delayed ' + edit.table + ' save and reload');
  }, {db:records(), intercept});
}

async function zeroRows(edit) {
  let rejected = false;
  const intercept = async ({call, reply}) => {
    if (write(call, edit.table) && !rejected) {
      rejected = true;
      await reply([], 200);
      return true;
    }
  };
  await run(async ({page, db, assert, calls}) => {
    const writes = () => calls.filter(call => write(call, edit.table));
    const before = structuredClone(row(db, edit.table));
    await open(page, edit.section);
    await edit.first(page);
    const retry = button(page, edit.retry);
    await retry.waitFor();
    // Wait beyond the transient 2.5s save banner. The draft and a recovery
    // action must still exist without an automatic replay.
    await delay(2750);
    assert.equal(await retry.isVisible(), true, 'A zero-row write needs a persistent retry');
    assert.equal(writes().length, 1, 'A rejected write cannot retry itself');
    assert.deepEqual(row(db, edit.table), before);
    assert.deepEqual(await edit.values(page), edit.draft, 'The failed edit should still be visible');
    await retry.click();
    await retry.waitFor({state:'hidden'});
    await page.locator('.write-indicator').waitFor({state:'hidden'});
    assert.equal(writes().length, 2);
    assert.deepEqual(edit.stored(row(db, edit.table)), edit.draft, 'Explicit retry should commit the same values');
    assert.deepEqual(await edit.values(page), edit.draft);
    console.log('PASS persistent retry and draft after zero-row ' + edit.table + ' save');
  }, {db:records(), intercept, context:{viewport:{width:390, height:844}}});
}

async function refreshFailure() {
  let eventFailed = false, refreshFailed = false;
  const intercept = async ({call, reply}) => {
    if (write(call, 'events')) {
      eventFailed = true;
      await reply({message:'Fictional event rejected'}, 403);
      return true;
    }
    if (eventFailed && !refreshFailed && call.method === 'GET' && call.table === 'app_settings') {
      refreshFailed = true;
      await reply({message:'Fictional refresh interrupted'}, 403);
      return true;
    }
  };
  await run(async ({page, db, assert, calls}) => {
    await open(page, 'History');
    const note = field(page, 'Matter note');
    const text = 'Private practice note for Avery\nStill unfinished.';
    await note.fill(text);
    await section(page, 'Dates & records');
    await field(page, 'Event title').fill('Fictional review');
    const response = page.waitForResponse(r => r.status() === 403 &&
      new URL(r.url()).pathname === '/rest/v1/app_settings');
    await button(page, 'Add Event').click();
    await response;
    const retry = button(page, 'Retry refresh');
    await retry.or(button(page, 'Retry loading')).first().waitFor();
    assert(eventFailed && refreshFailed, 'Both the event and the follow-up read must have failed');
    assert.equal(await button(page, 'Retry loading').isVisible(), false, 'A failed background read must not unmount the workspace');
    await section(page, 'History');
    assert.equal(await page.locator('#matter-workspace-title').innerText(), 'Avery Lane');
    assert.equal(await note.inputValue(), text);
    await retry.click();
    await retry.waitFor({state:'hidden'});
    assert.equal(await note.inputValue(), text, 'A successful retry must retain the note too');
    assert.equal(db.matter_notes.length, 0, 'The unfinished note remains private');
    assert.equal(calls.filter(call => call.method !== 'GET').length, 1, 'No retries or implicit note save');
    console.log('PASS failed event and failed background refresh retain the private note draft');
  }, {db:records(), intercept});
}

(async () => {
  for (const edit of edits) await delayed(edit);
  for (const edit of edits) await zeroRows(edit);
  await refreshFailure();
})().catch(error => { console.error(error); process.exitCode = 1; });
