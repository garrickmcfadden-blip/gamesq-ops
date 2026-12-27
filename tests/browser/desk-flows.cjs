// Use an isolated, synthetic build as described in README.md.
const {run,fixture,uid,stamp,date}=require('./smoke.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const btn=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const lbl=(root,name)=>root.getByLabel(name,{exact:true});
const visible=loc=>loc.waitFor({state:'visible'});
const hidden=loc=>loc.waitFor({state:'hidden'});
const press=(root,name)=>btn(root,name).click();
const nav=(p,name)=>press(p.locator('.workspace-navigation'),name);
const section=(p,name)=>press(p.locator('.workspace-matter-nav'),name);
const file=(p,name)=>visible(p.locator('#matter-workspace-title').filter({hasText:name}));
const dialog=(p,name)=>p.getByRole('dialog',{name,exact:true});
const focus=async loc=>assert(await loc.evaluate(el=>document.activeElement===el),'Expected keyboard focus on '+loc);
function sample(){
  const db=fixture();
  db.matters[1].claim_number='TRAIN-4/842';
  db.matter_notes=Array.from({length:12},(_,i)=>({id:uid(600+i),matter_id:uid(2),created_at:stamp(-10-i),body:'Synthetic note '+(i+1)}));
  // Additional matters prevent an empty group from masking a review regression.
  for(const [id,client_name,stage,extra] of [
    [8,'Morgan Test','Resolution',{settlement_reached_at:date(-10)}],
    [9,'Alex Example','Demand',{demand_sent_at:date(-80)}]
  ]){
    db.matters.push({...db.matters[2],id:uid(id),client_name,title:client_name+' · Sample '+id,stage});
    db.matter_milestones.push({matter_id:uid(id),...extra});
  }
  return db;
}
async function desk({page:p,calls,db}){
  const account=p.locator('.workspace-account');
  await visible(account.getByText('Garrick',{exact:true}));
  await visible(p.locator('.daily-brief'));
  const search=dialog(p,'Search workspace'), combo=search.getByRole('combobox');
  const task=dialog(p,'New task'), matter=lbl(task,'Task matter'), action=lbl(task,'Next action');
  const lookup=async query=>{
    await p.keyboard.press('Control+k');
    await visible(combo);
    await combo.fill(query);
    await combo.press('Enter');
    await hidden(search);
  };
  await press(p,'Search workspace');
  await visible(combo);
  await focus(combo);
  await combo.press('ArrowDown');
  assert.equal(await combo.getAttribute('aria-activedescendant'),'result-1');
  await combo.press('ArrowUp');
  assert.equal(await combo.getAttribute('aria-activedescendant'),'result-0');
  for(const [term,name] of [['(602) 555 0101','Robin Fields'],['sample6@example.invalid','Jules West'],['train4842','Robin Fields'],['preferred contact method','Robin Fields'],['Ávery LANE','Avery Lane']]){
    await combo.fill(term);
    await visible(search.getByRole('option').filter({hasText:name}));
  }
  for(const term of ['Parker Green','Archived task sentinel','Completed task sentinel']){
    await combo.fill(term);
    await visible(search.getByText(/No match/));
    assert.equal(await search.getByRole('option').count(),0);
  }
  await combo.press('Escape');
  await hidden(search);
  await lookup('new task');
  await visible(task);
  assert.equal(await matter.inputValue(),'');
  assert(await btn(task,'Add Task').isDisabled());
  await p.keyboard.press('Escape');
  await hidden(task);
  await lookup('preferred contact method');
  await file(p,'Robin Fields');
  const target=p.locator('#workspace-task-'+uid(103));
  await visible(target);
  await focus(target);
  assert.match(await target.innerText(),/Confirm preferred contact method/);
  // A queued dialog close event must not erase a newly opened search.
  for(let i=0;i<4;i++){
    await p.keyboard.press('Control+k');
    await visible(combo);
    await p.keyboard.press('Escape');
    await lookup('preferred contact method');
    await focus(target);
  }
  console.log('PASS keyboard navigation, rapid reopen, exact task focus, results and exclusions');

  await section(p,'History');
  const history=p.locator('.matter-history'), type=lbl(history,'Filter history by type'), query=lbl(history,'Search matter history');
  await type.selectOption('Notes');
  assert.equal(await history.locator('.history-row').count(),10);
  await press(history,/Show 2 more/);
  assert.equal(await history.locator('.history-row').count(),12);
  await type.selectOption('Tasks');
  await press(history,/^Undated/);
  await visible(history.getByText('Confirm preferred contact method',{exact:true}));
  await press(history,/^Future/);
  await visible(history.getByText('No matching entries',{exact:true}));
  await press(history,'Clear filters');
  await focus(query);
  await type.selectOption('Communications');
  await query.fill('carrier');
  await visible(history.getByText('Call to the carrier',{exact:true}));
  assert.equal(await history.locator('.history-row').count(),1);
  await press(history,/Add task for Robin Fields/);
  assert.equal(await matter.inputValue(),uid(2));
  await action.fill('Follow up on the fictional call');
  await lbl(task,'Task owner').selectOption('Doug');
  await lbl(task,'Task due date').fill(date(1));
  await p.keyboard.press('Escape');
  await hidden(task);
  const draft=lbl(p,'Matter note');
  await draft.fill('Unsaved practice note for Robin');
  await lbl(p,'Summary').fill('A different activity still needs confirmation.');
  const confirm=dialog(p,'Switch matters?');
  await lookup('Kai Hart');
  await visible(confirm);
  await focus(btn(confirm,'Cancel'));
  assert.match(await confirm.innerText(),/Robin Fields/);
  await press(confirm,'Cancel');
  await hidden(confirm);
  assert.equal(await draft.inputValue(),'Unsaved practice note for Robin');
  await lookup('Kai Hart');
  await visible(confirm);
  await confirm.getByRole('button').filter({hasNotText:/cancel/i}).click();
  await file(p,'Kai Hart');
  await section(p,'History');
  assert.equal(await query.inputValue(),'');
  assert.equal(await type.inputValue(),'All types');
  assert.equal(await draft.inputValue(),'');
  assert.doesNotMatch(await history.innerText(),/Synthetic note|Call to the carrier/);
  await press(p,'New task');
  assert.equal(await matter.inputValue(),uid(2),'A retained draft must not silently transfer clients');
  assert.equal(await action.inputValue(),'Follow up on the fictional call');
  assert.equal(await lbl(task,'Task owner').inputValue(),'Doug');
  assert.equal(await lbl(task,'Task due date').inputValue(),date(1));
  await press(task,'Clear draft');
  assert.equal(await action.inputValue(),'');
  assert(await btn(task,'Add Task').isDisabled());
  await press(task,'Close task');
  await hidden(task);
  console.log('PASS history filters, pagination, draft retention, cancellation and explicit discard');

  await lookup('Firm review');
  const review=p.locator('.readiness'), filter=lbl(review,'Search this group');
  await visible(review);
  for(const [group,client] of [[/^Client payments/,'Morgan Test'],[/^Calls & retainers/,'Avery Lane'],[/^Carrier updates/,'Jules West'],[/^Demand follow-up/,'Alex Example'],[/^Records & bills/,'Jules West'],[/^Waiting on others/,'Jules West']]){
    await press(review,group);
    assert.equal(await filter.inputValue(),'');
    await visible(btn(review,client));
    assert.doesNotMatch(await review.innerText(),/Terry Blue|Parker Green|Sam Vale/);
    await filter.fill('no-such-person');
    await visible(review.getByText(/No matches in this group/));
  }
  await filter.fill('practice clinic');
  await visible(review.getByText(/Itemized statement/));
  await press(review,'Add task for Jules West');
  assert.equal(await matter.inputValue(),uid(7));
  assert.equal(await calls.filter(c=>c.method!=='GET').length,0,'Review and draft interactions must not write');
  const title='Confirm synthetic itemized statement';
  await action.fill(title);
  await lbl(task,'Task owner').selectOption('Doug');
  await lbl(task,'Task due date').fill(date(3));
  await press(task,'Add Task');
  await hidden(task);
  await visible(p.getByText(/Task saved for Doug.*Jules West/));
  const matching=db.tasks.filter(t=>t.title===title);
  assert.equal(matching.length,1);
  assert.equal(matching[0].matter_id,uid(7));
  assert.equal(matching[0].owner,'Doug');
  assert.equal(matching[0].due_at,date(3)+'T16:00:00.000Z');
  await press(review,'Jules West');
  await file(p,'Jules West');
  console.log('PASS six review groups, search, case routing and linked task creation');

  await nav(p,'Agenda');
  const agenda=p.locator('.desk-agenda'), meetings=agenda.locator('.desk-meeting'), agendaFilter=lbl(agenda,'Filter agenda');
  await visible(agenda);
  await agendaFilter.fill('nobody here');
  await visible(agenda.getByText(/No matching entries/));
  await press(agenda,/^Past due/);
  await visible(agenda.getByText('Client check-in',{exact:true}));
  assert.equal(await btn(agenda,'Save .ics').count(),0);
  await press(agenda,/^All dates/);
  assert.doesNotMatch(await agenda.innerText(),/Archived task sentinel|Completed task sentinel/);
  await press(agenda,/^Internal targets/);
  assert.equal(await btn(agenda,'Save .ics').count(),0);
  await press(agenda,/^Recorded dates/);
  await agendaFilter.fill('Kai Hart');
  const statute=meetings.filter({hasText:'Statute date'});
  await visible(statute);
  const [download]=await Promise.all([p.waitForEvent('download'),press(statute,'Save .ics')]);
  try{
    assert.equal(download.suggestedFilename(),'Mission-Control-'+date(6)+'.ics');
    const ics=await fs.readFile(await download.path(),'utf8');
    assert(ics.includes('DTSTART;VALUE=DATE:'+date(6).replaceAll('-','')));
    assert(ics.includes('TRIGGER:-P1D'));
    assert.doesNotMatch(ics,/Kai|Hart|Statute|Sample|115e4882|example\.invalid/i);
  }finally{await download.delete()}
  await press(statute,'Follow up');
  assert.equal(await matter.inputValue(),uid(4));
  await press(task,'Close task');
  await press(agenda,/^Next 14 days/);
  await agendaFilter.fill(title);
  await visible(agenda.getByText(title,{exact:true}));
  await press(agenda,'Mark done · '+title);
  await visible(agenda.getByText(/No matching entries/));
  await p.reload({waitUntil:'networkidle'});
  assert.equal(db.tasks.find(t=>t.id===matching[0].id).status,'done');
  await press(p.locator('.commitments'),/Check calendar/);
  await file(p,'Kai Hart');
  assert(!calls.some(c=>c.method==='DELETE'||(c.method!=='GET'&&c.table!=='tasks')),'Unexpected write');
  console.log('PASS agenda, confidential calendar reminder, task completion and reload');
}
async function staff({page:p,calls}){
  const account=p.locator('.workspace-account');
  await visible(account.getByText('Doug',{exact:true}));
  await visible(p.locator('#team-queue'));
  assert.equal(await p.locator('.daily-brief').count(),0);
  await nav(p,'Firm review');
  await visible(p.locator('.workspace-analytics'));
  assert.equal(await p.locator('.readiness').count(),0);
  await nav(p,'Agenda');
  await visible(p.locator('.desk-agenda'));
  await press(account,'Sign out');
  await visible(p.locator('.signin'));
  assert.equal(await p.locator('.workspace-navigation').count(),0);
  await lbl(p,'Work email').fill('nobody@example.invalid');
  await press(p,'Email me a sign-in link');
  await visible(p.getByText(/Use an authorized GAMESQ email/));
  assert(!calls.some(c=>c.method!=='GET'));
  console.log('PASS staff UI scope, local sign-out and unauthorized email rejection');
}
(async()=>{
  await run(desk,{db:sample()});
  await run(staff,{role:'doug'});
})().catch(error=>{console.error(error);process.exitCode=1});
