'use strict';
// Offline-only rehearsal. Incomplete legacy rows must still be reviewable
// without patching their missing values on open or on unrelated edits.
const { run, fixture, uid } = require('./smoke.cjs');
const button = (root,name) => root.getByRole('button',{ name, exact:typeof name==='string' });
const navigate = (page,name) => button(page.locator('.workspace-navigation'),name).click();

async function trial(width) {
  const db=fixture();
  Object.assign(db.matters[0],{title:null, stage:null, priority:null, owner:null, next_action:null,
    claim_number:'QA-BLANK-01', projected_value:' ', last_activity:null});
  db.matters[1].projected_value='0.00';
  db.matters[2].projected_value='0.009';
  db.matter_notes.push({id:uid(700),matter_id:uid(1),body:null});
  db.activity_log.push({id:uid(701),matter_id:uid(1),summary:null,activity_type:'note',created_at:null});
  db.contacts.push({id:uid(702),matter_id:uid(1),name:null,role:null});
  delete db.tasks.find(t=>t.matter_id===uid(1)).owner;
  const original=structuredClone(db);
  await run(async({page,calls,assert})=>{
    const money=page.getByRole('region',{name:'Open pipeline'});
    const writes=()=>calls.filter(c=>c.method!=='GET');
    await navigate(page,'Firm review');
    const metric=button(money,/^Projected value/);
    assert.equal(await metric.locator('strong').innerText(),'$0');
    assert.match(await metric.innerText(),/1 of 5 matters/);
    await metric.click();
    const rows=money.locator('#firm-breakdown .firm-rows button');
    assert.equal(await rows.filter({hasText:'Avery Lane'}).locator('strong').innerText(),'Missing');
    assert.equal(await rows.filter({hasText:'Sam Vale'}).locator('strong').innerText(),'Check value');
    await button(page,'Search workspace').click();
    const find=page.getByRole('combobox',{name:'Find a case or action'});
    await find.fill('QA-BLANK-01');
    await find.press('Enter');
    const handoff=page.getByRole('region',{name:'Case handoff'});
    assert.match(await handoff.innerText(),/Owner Unassigned/);
    const details=async()=>button(page.locator('.workspace-matter-nav'),'Details').click();
    await details();
    const stage=page.locator('#matter-stage');
    const priority=page.getByRole('combobox',{name:'Priority',exact:true});
    for (const [element,label] of [[stage,/verify stage/i],[priority,/verify priority/i]]) {
      assert.equal(await element.inputValue(),'');
      assert.match(await element.locator('option:checked').innerText(),label);
      // Check the native option. The combobox itself must stay enabled to make a correction.
      assert(await element.isEnabled());
      assert(await element.locator('option:checked').evaluate(option=>option.disabled && option.matches(':disabled')));
    }
    assert.equal(await page.getByLabel('Owner',{exact:true}).inputValue(),'');
    assert.equal(await page.locator('#matter-projected-value').inputValue(),'');
    assert.equal(writes().length,0);
    assert.deepEqual(db,original);
    await stage.selectOption('Treatment');
    await page.getByText('Matter changes saved.',{exact:true}).first().waitFor();
    assert.deepEqual(writes().map(c=>[c.table,c.method,c.payload]),[['matters','PATCH',{stage:'Treatment'}]]);
    original.matters[0].stage='Treatment';
    assert.deepEqual(db,original);
    await page.reload();
    await navigate(page,'Case file');
    await details();
    assert.equal(await stage.inputValue(),'Treatment');
    assert.equal(await priority.inputValue(),'');
    assert.equal(writes().length,1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  },{db,context:{viewport:{width,height:850}}});
}
(async()=>{for(const width of [1440,390])await trial(width);})()
  .catch(e=>{console.error(e);process.exitCode=1;});
