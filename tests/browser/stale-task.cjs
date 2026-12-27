'use strict';

// Open one agenda, then have a second user reschedule its review at either
// boundary. The fixture applies the actual URL predicates of each PATCH.
const {run} = require('./smoke.cjs');
const {makeScenario} = require('../scenarios/seeds.cjs');

async function check(phase) {
  const scenario = makeScenario('A');
  const {input, expected} = scenario.jobs.deadline;
  const task = scenario.db.tasks.find(row => row.id === input.reviewId);
  const reschedule = () => { task.due_at = expected.movedReviewAt; };
  const final = structuredClone(scenario.db);
  final.tasks.find(row => row.id === task.id).due_at = expected.movedReviewAt;
  const params = call => new URLSearchParams(call.query);

  await run(async ({page, db, calls, assert}) => {
    const agenda = page.locator('.desk-agenda');
    await page.locator('.workspace-navigation').getByRole('button', {name:'Agenda', exact:true}).click();
    await agenda.getByRole('button', {name:/^All dates/}).click();
    const review = agenda.locator('.desk-meeting').filter({hasText:input.reviewTitle});
    const done = review.getByRole('button', {name:/^Mark done/});
    assert.equal(await review.getAttribute('data-day'), expected.reviewDay);
    assert.equal(task.due_at, expected.reviewAt);
    const start = calls.length;
    if (phase === 'before read') reschedule();

    // Also catch a transient success message that disappears on readback.
    await page.evaluate(() => {
      window.reportedSuccess = false;
      new MutationObserver(() => {
        if (document.body.textContent.includes('Task save verified.')) window.reportedSuccess = true;
      }).observe(document.body, {subtree:true, childList:true, characterData:true});
    });
    await done.click();
    await page.waitForFunction(() => /task changed on another screen|task save is unconfirmed|task save verified/i.test(document.body.textContent));

    assert.deepEqual(db, final, phase + ' must leave the rescheduled review open and all other data unchanged');
    assert.equal(await page.evaluate(() => window.reportedSuccess), false, 'Never show false success');
    const operations = calls.slice(start).filter(call => call.table === 'tasks');
    assert.deepEqual(operations.map(call => call.method),
      phase === 'before read' ? ['GET'] : ['GET', 'PATCH', 'GET'],
      'Detect early changes without writing. Re-read a rejected conditional write exactly once.');
    for (const call of operations) assert.equal(params(call).get('id'), 'eq.' + task.id);
    const patch = operations.find(call => call.method === 'PATCH');
    if (patch) {
      assert.deepEqual(patch.payload, {status:'done'});
      assert.equal(params(patch).get('due_at'), 'eq.' + expected.reviewAt);
      assert.equal(params(patch).get('matter_id'), 'eq.' + task.matter_id);
      assert.equal(params(patch).has('title'), false, 'Keep task descriptions out of request URLs');
    }
    await page.getByRole('status', {name:'Task save status'}).getByText(/No status change was made/i).waitFor();
    assert.equal(await review.getAttribute('data-day'), expected.movedReviewDay);
    assert.equal(await done.isEnabled(), true, 'The revised task should be available after review');
    console.log('PASS rescheduled task remains open, conflict visible, new date shown (' + phase + ')');
  }, {
    db:scenario.db, now:scenario.now,
    intercept: ({call}) => {
      if (phase === 'before patch' && call.table === 'tasks' && call.method === 'PATCH') reschedule();
    },
  });
}

(async () => {
  for (const phase of ['before read', 'before patch']) await check(phase);
})().catch(error => { console.error(error); process.exitCode = 1; });
