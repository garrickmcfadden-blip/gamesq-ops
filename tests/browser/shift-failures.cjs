'use strict';

const {run}=require('./smoke.cjs');
const {makeScenario}=require('../scenarios/seeds.cjs');
const s=makeScenario('B');
const {input,expected}=s.jobs.deadline;
const before=structuredClone(s.db);
let changes=0;
async function interrupt({call,reply}) {
  if(call.table==='tasks'&&call.method==='PATCH'){
    changes++;
    await reply({message:'Interrupted task update'},503);return true;
  }
}
const btn=(p,name)=>p.getByRole('button',{name,exact:typeof name==='string'});
const due=db=>db.tasks.find(t=>t.id===input.reviewId).due_at;
run(async({page:p,db,calls,assert})=>{
  const agenda=p.locator('.desk-agenda');
  await btn(p.locator('.workspace-navigation'),'Agenda').click();
  await btn(agenda,/^Discovery Responses Due/).click();
  const row=p.locator('.response-review');
  const modal=p.getByRole('dialog',{name:'Move response and review'});
  await btn(row,'Move dates together').click();
  await modal.getByLabel('New response date').fill(input.movedDay);
  await btn(modal,'Cancel').click();
  assert.equal(calls.filter(c=>c.method!=='GET').length,0);
  await btn(row,'Move dates together').click();
  await modal.getByLabel('New response date').fill(input.movedDay);
  await modal.getByRole('checkbox').check();
  await btn(modal,'Save both dates').click();
  const issue=p.locator('.response-notice');
  await issue.getByText(/previous date/).waitFor();
  assert.equal(changes,1);
  assert.equal(due(db),expected.reviewAt);
  assert.equal(db.matter_milestones.find(m=>m.matter_id===input.matterId).discovery_responses_due_at,input.movedDay);
  assert.deepEqual(db.events,before.events);
  assert.deepEqual(db.tasks,before.tasks);
  assert.equal(await row.locator('.review-saved').count(),0);
  const value=await p.evaluate(()=>Object.entries(sessionStorage).filter(([k])=>k.startsWith('gamesq.review-date.')).map(([,v])=>v));
  assert.equal(value.length,1);
  assert.deepEqual(JSON.parse(value[0]),{taskId:input.reviewId,matterId:input.matterId});
  await p.reload({waitUntil:'networkidle'});
  await issue.getByText(/interrupted/).waitFor();
  await btn(issue,'Read both dates again').click();
  await btn(issue,'I checked both dates').waitFor();
  db.tasks.find(t=>t.id===input.reviewId).owner='Doug';
  await btn(issue,'I checked both dates').click();
  await issue.getByText(/Doug/).waitFor();
  await btn(issue,'I checked both dates').click();
  await issue.waitFor({state:'hidden'});
  assert.equal(changes,1,'No automatic replay');
  assert.equal(calls.filter(c=>c.method!=='GET').length,2);
  assert.equal(due(db),expected.reviewAt);
  console.log('PASS atomicity boundary explicit, marker with IDs only, safe reload and stale recheck');
},{db:s.db,now:s.now,intercept:interrupt,context:{viewport:{width:390,height:844}}}).catch(e=>{console.error(e);process.exitCode=1;});
