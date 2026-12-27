'use strict';
// Exercise both roles with synthetic client names and an in-memory data source.
// No service, calendar, notification or contact destination is reachable.
const { run, fixture, date, uid } = require('./smoke.cjs');
const path = require('node:path');
const out = process.env.MC_INTAKE_EVIDENCE;
const button = (scope,name) => scope.getByRole('button',{name,exact:typeof name==='string'});
const field = (scope,name) => scope.getByLabel(name,{exact:true});
const directory = p => button(p.locator('.workspace-navigation'),'Matters').click();
const title = 'January incident near the park';
const person = 'Harbor Meadows';
const action = 'Confirm when the client wants a call';
const edited = 'Separate matter for this client';
const caseId = 'M-550174';
const write = c => c.method!=='GET';
const views = [{width:1440,height:900},{width:390,height:844},{width:320,height:720}];

async function fill(root) {
  await field(root,'Client name').fill(person);
  await field(root,'Matter title').fill(title);
  await field(root,'Next action').fill(action);
  await field(root,'Owner').fill('Doug');
  await field(root,'Claim number').fill(caseId);
  await field(root,'Incident date').fill('2024-02-29');
}

async function inspect(viewport, role) {
  const db = fixture();
  db.matters[0].claim_number='AZ-1074-Q';
  db.matters[5].claim_number='ZA-510';
  await run(async ({page:p,other,calls,assert})=>{
    const shot=async name=>{
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow on '+name);
      if(out) await p.screenshot({path:path.join(out,role+'-'+viewport.width+'-'+name+'.png'),animations:'disabled'});
    };
    await directory(p);
    await button(p,'New matter').click();
    const form=p.locator('.matter-intake');
    const submit=button(form,'Create Matter');
    await submit.click();
    assert.equal(await field(form,'Client name').getAttribute('aria-invalid'),'true');
    assert(await field(form,'Client name').evaluate(el=>document.activeElement===el));
    // The tab sequence must follow the visible order. Rotating the same
    // device must preserve the fields and the draft, without a write.
    const fields = [field(form,'Next action'),field(form,'Client phone')];
    async function layout(width) {
      const phone = width <= 660;
      await p.waitForFunction(small=>{
        const next = document.querySelector('.intake-nextAction input');
        const tel = document.querySelector('.intake-clientPhone input');
        return (next.getBoundingClientRect().y < tel.getBoundingClientRect().y) === small;
      },phone);
      await field(form,'Matter title').focus();
      await p.keyboard.press('Tab');
      assert(await fields[phone?0:1].evaluate(el=>el===document.activeElement));
    }
    await layout(viewport.width);
    await fields[0].fill('Confirm tomorrow');
    await fields[1].fill('602-555-0161');
    const swapped = viewport.width===1440 ? views[1] : views[0];
    await p.setViewportSize(swapped);
    await layout(swapped.width);
    await p.setViewportSize(viewport);
    await layout(viewport.width);
    assert.equal(await fields[0].inputValue(),'Confirm tomorrow');
    assert.equal(await fields[1].inputValue(),'602-555-0161');
    assert.equal(calls.filter(write).length,0);
    await fields[0].fill('');
    await fields[1].fill('');
    await field(form,'Client name').fill('Avery Lane');
    await field(form,'Matter title').fill(edited);
    await field(form,'Claim number').fill('AZ 1074Q');
    const matches=form.locator('.intake-matches');
    const check=matches.getByRole('checkbox');
    await matches.waitFor();
    assert((await matches.innerText()).includes('Same name and claim'));
    assert(await submit.isDisabled());
    const jump=button(form,/1 possible match Compare/);
    assert.equal(await jump.count(),1);
    assert.equal(await button(form,/Claim on file Compare/).count(),1);
    await button(form,/Claim on file Compare/).click();
    assert(await matches.getByRole('heading').evaluate(el=>document.activeElement===el));
    await button(matches,'Enter date for the draft incident').click();
    assert(await field(form,'Incident date').evaluate(el=>document.activeElement===el));
    assert.equal(await field(form,'Incident date').inputValue(),'','Date must come from the user');
    await field(form,'Incident date').fill('2023-06-22');
    await button(form,'Review matches to continue').click();
    assert(await matches.getByRole('heading').evaluate(el=>document.activeElement===el));
    await jump.first().click();
    assert(await matches.getByRole('heading').evaluate(el=>document.activeElement===el));
    assert((await matches.innerText()).includes('Dates differ'));
    assert((await matches.innerText()).includes('Jun 22, 2023'));
    await shot('match');
    await button(matches,/Open Avery Lane/).click();
    await p.locator('#matter-workspace-title').filter({hasText:'Avery Lane'}).waitFor();
    await directory(p);
    await button(p,'Resume intake').click();
    assert.equal(await field(form,'Matter title').inputValue(),edited);
    await check.check();
    assert(await submit.isEnabled());
    await field(form,'Incident date').fill('2023-06-23');
    assert(!(await check.isChecked()),'Changing the date requires a fresh comparison');
    assert(await submit.isDisabled());
    await check.check();
    await field(form,'Claim number').fill('za510');
    assert(!(await check.isChecked()));
    assert((await matches.innerText()).includes('Archived'));
    assert.equal(await matches.locator('li').count(),2);
    assert(await submit.isDisabled());
    await button(form,'Discard draft').click();
    await button(p.getByRole('dialog',{name:'Discard this intake?'}),'Cancel').click();
    assert.equal(await field(form,'Claim number').inputValue(),'za510');
    await button(form,'Discard draft').click();
    await button(p.getByRole('dialog',{name:'Discard this intake?'}),'Discard intake').click();
    await button(p,'New matter').click();
    assert.equal(await field(form,'Client name').inputValue(),'');
    await fill(form);
    await shot('ready');
    assert.equal(calls.filter(write).length,0);
    await submit.click();
    const saved=p.getByRole('region',{name:'Saved intake'});
    await saved.waitFor();
    assert((await saved.innerText()).includes(person));
    const row=db.matters.find(m=>m.client_name===person);
    assert(row && row.id && row.incident_date==='2024-02-29');
    assert.equal(row.owner,'Doug');
    assert.equal(row.stage,'Intake');
    assert.equal(row.projected_value,null);
    assert.equal(row.statute_date,null);
    assert.deepEqual(calls.filter(write).map(c=>c.table),['matters']);
    const headerTask=button(p.locator('.workspace-header'),'New task');
    const followButton=button(saved,'Set follow-up');
    const colors=async control=>control.evaluate(el=>getComputedStyle(el).backgroundColor);
    assert.notEqual(await colors(headerTask),await colors(followButton),'Keep the file-specific next step visually distinct');
    await shot('saved');
    await button(saved,'Set follow-up').click();
    const dialog=p.getByRole('dialog',{name:'New task'});
    assert.equal(await field(dialog,'Task matter').inputValue(),row.id);
    assert.equal(await field(dialog,'Next action').inputValue(),action);
    assert.equal(await field(dialog,'Task owner').inputValue(),'Doug');
    assert.equal(await field(dialog,'Task due date').inputValue(),'');
    await field(dialog,'Task due date').fill(date(3));
    await field(dialog,'Task due time').fill('11:15');
    await shot('follow');
    await button(dialog,'Add Task').click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(db.tasks[0].matter_id,row.id);
    assert.equal(db.tasks[0].owner,'Doug');
    assert.equal(db.tasks[0].due_at,date(3)+'T18:15:00.000Z');
    assert.equal(await button(saved,'Set follow-up').count(),0);
    await button(saved,'Add client contact').click();
    const contact=p.locator('#matter-add-contact');
    await contact.waitFor();
    assert.equal(await field(contact,'Name').inputValue(),person);
    assert(await field(contact,'Phone').evaluate(el=>document.activeElement===el));
    await field(contact,'Phone').fill('602-555-0157');
    await button(contact,'Add Contact').click();
    await p.locator('.workspace-client-card').getByText('602-555-0157',{exact:true}).waitFor();
    assert.equal(db.contacts[0].matter_id,row.id);
    assert.deepEqual(calls.filter(write).map(c=>c.table),['matters','tasks','contacts']);
    for (const q of [p,other]){
      await q.reload({waitUntil:'networkidle'});
      await button(q,'Search workspace').click();
      const search=q.getByRole('dialog',{name:'Search workspace'});
      await search.getByRole('combobox').fill(caseId);
      await q.keyboard.press('Enter');
      await q.locator('#matter-workspace-title').filter({hasText:person}).waitFor();
      assert((await q.locator('.case-facts').innerText()).includes(caseId));
      assert((await q.locator('.file-next').innerText()).includes(action));
      assert((await q.locator('.workspace-client-card').innerText()).includes('602-555-0157'));
    }
    assert.equal(db.matters.filter(m=>m.claim_number===caseId).length,1);
    assert.equal(db.tasks.filter(t=>t.matter_id===row.id).length,1);
    assert.equal(calls.filter(write).length,3);
    console.log('PASS',role,viewport.width,'intake, match, interrupted draft, confirmation, verified follow-up, client contact and two session reload');
  },{db,role,team:true,context:{viewport}});
}

async function recover(lost) {
  let attempted=false,denied=false;
  await run(async ({page:p,db,calls,assert})=>{
    await directory(p);
    await button(p,'New matter').click();
    const form=p.locator('.matter-intake');
    await fill(form);
    await button(form,'Create Matter').click();
    await button(form,'Retry original save').waitFor();
    assert.equal(await field(form,'Matter title').inputValue(),title);
    assert(await field(form,'Client name').isDisabled());
    assert.equal(db.matters.filter(m=>m.client_name===person).length,lost?1:0);
    assert.equal(await p.locator('#intake-confirmed').count(),0);
    await button(p.locator('.workspace-navigation'),'Today').click();
    await directory(p);
    await button(p,'Check intake').click();
    await button(form,'Retry original save').click();
    await p.locator('#intake-confirmed').waitFor();
    const posts=calls.filter(write);
    assert.equal(posts.length,2);
    assert.deepEqual(posts[0].payload,posts[1].payload);
    assert(posts[0].payload.id && posts[0].payload.id!==uid(1));
    assert.equal(db.matters.filter(m=>m.client_name===person).length,1);
    console.log('PASS intake save retry after',lost?'lost receipt':'missing write', 'and denied read, same ID');
  },{role:'doug',context:{viewport:views[1]},intercept:async({call,db,reply})=>{
    if(call.table!=='matters')return;
    if(call.method==='POST'&&!attempted){
      attempted=true;
      if(lost)db.matters.unshift({...call.payload,created_at:new Date().toISOString(),archived:false});
      await reply([],200);return true;
    }
    if(call.method==='GET'&&attempted&&!denied&&call.query.includes('id=eq.')){
      denied=true;await reply({},403);return true;
    }
  }});
}

(async()=>{
  await recover(false);
  await recover(true);
  for (const v of views) await inspect(v,v.width===1440?'garrick':'doug');
})().catch(error=>{console.error(error);process.exitCode=1;});
