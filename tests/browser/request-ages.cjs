'use strict';
// Intercepted synthetic data only. Two requests to one provider plus a newer provider.
const { run } = require('./smoke.cjs');
const { makeScenario } = require('../scenarios/seeds.cjs');
const btn=(scope,name)=>scope.getByRole('button',{name,exact:typeof name==='string'});
const nav=(p,name)=>btn(p.locator('.workspace-navigation'),name).click();
const field=(p,name)=>p.getByLabel(name,{exact:true});

function requestScenario() {
  const scenario=makeScenario('A');
  const {db,uid,date,stamp}=scenario;
  for (const item of db.waiting_items) item.updated_at=stamp(-3);
  db.contacts.push({id:uid(790),name:'Harbor Rehab',matter_id:uid(3),role:'provider',created_at:stamp(-43)});
  const add=(id,waiting_on,subject,age_label)=>db.waiting_items.push({
    id:uid(id),matter_id:uid(3),subject,waiting_on,age_label,next_step:'Confirm receipt',created_at:stamp(-43),
  });
  add(791,'Harbor Rehab','Itemized bill','Requested · '+date(-2));
  add(792,'Copper Trail Clinic','Imaging report','Requested · '+date(-28));
  add(793,'Harbor','Unconfirmed recipient','Ticket 3200 · '+date(-20));
  return scenario;
}

async function verify(width) {
  const {db,now,uid,date,stamp}=requestScenario();
  const original=structuredClone(db);
  await run(async({page,other,calls,assert,advance})=>{
    const panel=page.getByRole('region',{name:'Records and bills by age'});
    const rows=panel.locator('.provider-request');
    const selected=label=>rows.filter({hasText:label});
    const enter=()=>btn(panel,/^Provider requests/).click();
    const query=field(panel,'Search requests');
    const writes=()=>calls.filter(c=>c.method!=='GET');
    const fit=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Provider controls fit');
    const queue=page.locator('.request-queue');
    await queue.waitFor();
    assert.equal(await queue.locator(':scope > button').count(),1);
    assert.match(await queue.innerText(),/28 days/);
    assert.match(await queue.innerText(),/Check request dates · 4/);
    await nav(other,'Firm review');
    await other.locator('#workspace-analytics-title').waitFor();
    assert.equal(await other.locator('.records-aging').count(),0);
    await nav(page,'Firm review');
    const first=panel.getByRole('article',{name:'Casey Morgan',exact:true});
    assert.equal(await first.locator('.records-age strong').innerText(),'35 days');
    assert.match(await first.innerText(),/2 days/);
    await enter();
    assert.equal(await rows.count(),5);
    assert.equal(await panel.getByText('Receipt unconfirmed',{exact:true}).count(),5);
    assert.match(await panel.locator('.records-note').innerText(),/differently named tasks/);
    if(width<=390) {
      const bounds=await panel.evaluate(el=>{
        const controls=el.querySelectorAll('.request-tabs button,.request-view button,.records-filters input,.records-filters select,.request-find input,.provider-request button');
        return {targets:[...controls].every(e=>e.offsetHeight>=44 && e.offsetWidth>=44),
          bottom:Math.round(el.querySelector('.provider-request .records-buttons').getBoundingClientRect().bottom-el.getBoundingClientRect().top)};
      });
      assert(bounds.targets);
      if(width===390)assert(bounds.bottom<=800,'Both provider actions fit on a single mobile screen');
    }
    assert.equal(await panel.locator('.other-requests summary').innerText(),'Other recipients · 1');
    await query.fill('Morgan');
    assert.deepEqual(await rows.locator('.records-age strong').allInnerTexts(),['28 days','2 days','Undated']);
    assert.match(await selected('Visit notes').innerText(),/Recorded label “35 days”/);
    assert.equal(await selected('Harbor Rehab').locator('time').getAttribute('datetime'),date(-2));
    await btn(panel,/^Over 21 days/).click();
    assert.equal(await rows.count(),1);
    assert.match(await rows.first().innerText(),/Imaging report/);
    await btn(panel,/^21 days or less/).click();
    assert.equal(await rows.count(),1);
    assert.match(await rows.first().innerText(),/Harbor Rehab/);
    await fit();
    await btn(panel,/^All /).click();
    await panel.getByRole('combobox',{name:'Owner'}).selectOption('Garrick');
    assert.equal(await rows.count(),0);
    await panel.getByRole('combobox',{name:'Owner'}).selectOption('');
    await query.fill('Harbor');
    assert.equal(await rows.count(),1);
    const dialog=page.getByRole('dialog',{name:'New task'});
    await btn(rows.first(),'Add dated task').click();
    assert.equal(await field(dialog,'Task matter').inputValue(),uid(3));
    assert(await field(dialog,'Task matter').isDisabled());
    const prompt='Follow up with Harbor Rehab about Itemized bill';
    assert.equal(await field(dialog,'Next action').inputValue(),prompt);
    assert(await btn(dialog,'Add Task').isDisabled());
    await btn(dialog,'Close task').click();
    await btn(page,'New task').click();
    assert(await field(dialog,'Task matter').isDisabled());
    assert(await field(dialog,'Task due date').evaluate(el=>el.required));
    assert(await btn(dialog,'Add Task').isDisabled());
    await field(dialog,'Task due date').fill(date(3));
    await field(dialog,'Task owner').selectOption('Doug');
    await btn(dialog,'Close task').click();
    await query.fill('Imaging');
    await btn(rows.first(),'Add dated task').click();
    assert.equal(await field(dialog,'Next action').inputValue(),prompt);
    assert.equal(await field(dialog,'Task owner').inputValue(),'Doug');
    assert.equal(await field(dialog,'Task due date').inputValue(),date(3));
    assert(await btn(dialog,'Add Task').isDisabled());
    assert(await field(dialog,'Next action').isDisabled());
    assert.match(await dialog.getByRole('alert').innerText(),/different request on the same file/);
    await btn(dialog,'Close task').click();
    await query.fill('Quartz');
    await btn(rows.first(),'Add dated task').click();
    assert.equal(await field(dialog,'Next action').inputValue(),prompt);
    assert(await btn(dialog,'Add Task').isDisabled());
    assert.match(await dialog.getByRole('alert').innerText(),/different file/);
    await btn(dialog,'Close task').click();
    await query.fill('Harbor');
    await btn(rows.first(),'Add dated task').click();
    assert.equal(writes().length,0);
    await btn(dialog,'Add Task').click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(writes().length,1);
    const savedTask=db.tasks.find(row=>row.owner==='Doug'&&row.title===prompt&&row.matter_id===uid(3)&&row.due_at===date(3)+'T16:00:00.000Z');
    assert(savedTask);
    const openTask=btn(rows.first(),'Open task');
    await openTask.waitFor();
    assert.equal(await btn(rows.first(),'Add dated task').count(),0);
    assert.match(await openTask.innerText(),/Doug · Due/);
    assert.equal(await openTask.locator('time').getAttribute('datetime'),date(3));
    assert.match(await rows.first().innerText(),/Receipt unconfirmed/);
    await openTask.click();
    await page.locator('#workspace-task-'+savedTask.id+':focus').waitFor();
    const back=btn(page,/Return to provider requests/);
    await back.click();
    await panel.locator('.provider-request:focus').waitFor();
    assert.equal(await query.inputValue(),'Harbor');
    assert.equal(await btn(selected('Harbor Rehab'),'Open task').count(),1);
    await query.fill('Copper');
    await panel.getByRole('combobox',{name:'Owner'}).selectOption('Doug');
    await field(panel,'Days since request').fill('16');
    await btn(panel,/^Date unknown/).click();
    assert.equal(await rows.count(),1);
    await btn(rows.first(),'Open request').click();
    const opener=page.locator('#waiting-edit-'+uid(300));
    await page.locator('#waiting-edit-'+uid(300)+':focus').waitFor();
    await opener.click();
    assert.equal(await field(page,'Subject').inputValue(),'Visit notes');
    const day=field(page,'Requested on');
    assert.equal(await day.inputValue(),'');
    assert.match(await page.locator('.request-day').innerText(),/Recorded label “35 days”/);
    await day.fill(date(1));
    assert(await btn(page,'Save Waiting Item').isDisabled());
    await day.fill(date(-7));
    await fit();
    await btn(page,'Save Waiting Item').click();
    await btn(page,'Add Waiting Item').waitFor();
    assert.deepEqual(writes().map(c=>c.table),['tasks','waiting_items']);
    const updated=original.waiting_items.find(i=>i.id===uid(300));
    updated.updated_at=new Date(now).toISOString();
    updated.age_label='Requested · '+date(-7)+'\n35 days';
    assert.deepEqual(db.waiting_items,original.waiting_items);
    assert.deepEqual(db.matter_milestones,original.matter_milestones);
    await back.click();
    await panel.locator('.request-returned:focus').waitFor();
    assert.match(await panel.innerText(),/outside the current results/);
    assert.equal(await query.inputValue(),'Copper');
    assert.equal(await panel.getByRole('combobox',{name:'Owner'}).inputValue(),'Doug');
    assert.equal(await field(panel,'Days since request').inputValue(),'16');
    assert.equal(await btn(panel,/^Date unknown/).getAttribute('aria-pressed'),'true');
    assert.equal(await rows.count(),0);
    assert(!page.url().includes('Copper'));
    await btn(panel,/^16 days or less/).click();
    assert.match(await selected('Visit notes').innerText(),/7 days/);
    assert.equal(await panel.locator('.request-returned').count(),0);
    await fit();
    await page.reload({waitUntil:'networkidle'});
    await queue.waitFor();
    assert.equal(await queue.locator(':scope > button').count(),1);
    await advance(stamp(1,8));
    await queue.locator(':scope > button').filter({hasText:'Visit notes'}).waitFor();
    assert.match(await queue.innerText(),/8 days/);
    await nav(page,'Firm review');
    await enter();
    await query.fill('Morgan');
    assert.deepEqual(await rows.locator('.records-age strong').allInnerTexts(),['29 days','8 days','3 days']);
    await fit();
    assert.equal(writes().length,2);
    console.log('PASS '+width+' independent provider ages, assigned follow-up, date validation, old label retention and next-day refresh');
  },{db,now,team:true,context:{viewport:{width,height:844}}});
}
async function verifyProtection() {
  const {db,now,uid,date,stamp}=requestScenario();
  const target=db.waiting_items.find(i=>i.id===uid(300));
  let loseInsert=true,loseUpdate=true,race=false;
  await run(async({page,assert,calls})=>{
    const open=page.locator('#waiting-edit-'+uid(300));
    const other=page.locator('#waiting-edit-'+uid(791));
    const subject=field(page,'Subject');
    const day=field(page,'Requested on');
    const confirm=page.getByRole('dialog',{name:'Replace waiting item draft?'});
    const stale=page.getByRole('alert').filter({hasText:'This item changed or was removed'});
    const writes=()=>calls.filter(c=>c.method!=='GET');
    const edit=()=>btn(page,'Save Waiting Item').click();
    await nav(page,'Firm review');
    const panel=page.locator('.records-aging');
    await btn(panel,/^Provider requests/).click();
    await field(panel,'Search requests').fill('Morgan');
    await btn(panel.locator('.provider-request').filter({hasText:'Visit notes'}).first(),'Open request').click();
    await open.click();
    await day.press('1');
    assert(await day.evaluate(el=>el.validity.badInput));
    await edit();
    assert(await day.evaluate(el=>el===document.activeElement));
    assert.deepEqual(writes(),[]);
    await day.fill(date(-6));
    await open.click();
    assert.equal(await day.inputValue(),date(-6));
    await other.click();
    await btn(confirm,'Cancel').click();
    assert.equal(await day.inputValue(),date(-6));
    await other.click();
    await btn(confirm,'Discard draft and edit').click();
    assert.equal(await day.inputValue(),date(-2));
    assert.equal(await subject.inputValue(),'Itemized bill');
    await subject.press('Escape');
    await subject.fill('Readback after lost insert');
    await day.fill(date(-3));
    await open.click();
    await btn(confirm,'Cancel').click();
    assert.equal(await subject.inputValue(),'Readback after lost insert');
    assert.deepEqual(writes(),[]);
    await btn(page,'Add Waiting Item').click();
    await page.getByText('Readback after lost insert',{exact:true}).first().waitFor();
    assert.equal(await day.inputValue(),'');
    assert.equal(db.waiting_items.filter(i=>i.subject==='Readback after lost insert').length,1);
    assert.deepEqual(writes().map(c=>c.method),['POST']);
    await open.click();
    await day.fill(date(-4));
    await edit();
    await btn(page,'Retry waiting item').waitFor();
    assert.equal(await day.inputValue(),date(-4));
    assert(await other.isDisabled());
    await btn(page,'Retry waiting item').click();
    await btn(page,'Add Waiting Item').waitFor();
    assert.deepEqual(writes().map(c=>c.method),['POST','PATCH']);
    assert.equal(target.age_label,'Requested · '+date(-4)+'\n35 days');
    await open.click();
    await day.fill(date(-3));
    target.age_label='Corrected in a separate session';
    await edit();
    await stale.waitFor();
    assert.equal(await day.inputValue(),date(-3));
    assert.equal(target.age_label,'Corrected in a separate session');
    assert.deepEqual(writes().map(c=>c.method),['POST','PATCH']);
    await btn(stale,'Clear draft').click();
    await open.click();
    assert.equal(await day.inputValue(),'');
    await day.fill(date(-1));
    race=true;
    await edit();
    await stale.waitFor();
    assert.equal(await day.inputValue(),date(-1));
    assert.equal(target.age_label,'Earlier correction wins');
    assert.deepEqual(writes().map(c=>c.method),['POST','PATCH','PATCH']);
    for(const call of writes().filter(c=>c.method==='PATCH')){
      const query=new URLSearchParams(call.query);
      assert.deepEqual([...query.keys()].sort(),['id','matter_id','select','updated_at']);
      assert.equal(query.get('matter_id'),'eq.'+uid(3));
    }
    assert.equal(db.waiting_items.filter(i=>i.id===target.id).length,1);
    console.log('PASS draft switching, lost create and edit receipts, stale edits and concurrent changes');
  },{db,now,context:{viewport:{width:390,height:844}},intercept:async({call,reply})=>{
    if(call.table!=='waiting_items')return;
    if(call.method==='POST'&&loseInsert){
      loseInsert=false;
      db.waiting_items.unshift({...call.payload,updated_at:now});
      await reply([],200);
      return true;
    }
    if(call.method==='PATCH'&&loseUpdate){
      loseUpdate=false;
      Object.assign(target,call.payload);
      await reply([],200);
      return true;
    }
    if(call.method==='PATCH'&&race){
      target.age_label='Earlier correction wins';
      target.updated_at=stamp(0,9);
    }
  }});
}
async function verifyExistingTasks() {
  const {db,now,uid,stamp,date}=requestScenario();
  const title='Follow up with Copper Trail Clinic about Imaging report';
  const task={
    matter_id:uid(3),title,status:'open',owner:'Doug',due_at:stamp(2),created_at:stamp(-3),priority:'medium',
  };
  db.tasks.unshift({...task,id:uid(940),status:'waiting'}, {...task,id:uid(941),status:'in_progress',owner:'Garrick',due_at:null},
    {...task,id:uid(942),status:'done'}, {...task,id:uid(943),matter_id:uid(4)}, {...task,id:uid(944),title:title+' copy'});
  await run(async({page,assert,calls})=>{
    await nav(page,'Firm review');
    const panel=page.locator('.records-aging');
    await btn(panel,/^Provider requests/).click();
    const row=panel.locator('.provider-request').filter({hasText:'Imaging report'}).first();
    const matches=btn(row,'Open task');
    await matches.first().waitFor();
    assert.equal(await matches.count(),2);
    assert.equal(await btn(row,'Add dated task').count(),0);
    assert.equal(await matches.filter({hasText:'Doug'}).locator('time').getAttribute('datetime'),date(2));
    const untimed=matches.filter({hasText:'Garrick'});
    assert.match(await untimed.innerText(),/No due date/);
    assert.match(await row.innerText(),/Receipt unconfirmed/);
    assert.match(await row.innerText(),/File marks bills complete/);
    await untimed.click();
    await page.locator('#workspace-task-'+uid(941)+':focus').waitFor();
    assert.equal(calls.filter(c=>c.method!=='GET').length,0);
    console.log('PASS multiple matching tasks, undated follow-up, receipt status and task focus');
  },{db,now,context:{viewport:{width:390,height:844}}});
}
if (require.main===module) (async()=>{
  for (const width of [1440,390,320]) await verify(width);
  await verifyProtection();
  await verifyExistingTasks();
})()
  .catch(error=>{console.error(error);process.exitCode=1;});
module.exports={requestScenario};
