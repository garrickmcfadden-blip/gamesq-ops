'use strict';
// Optional targeted rehearsal. An existing task already has the same file,
// title, owner and due time. The save link must follow the new verified ID.
const {run}=require('./smoke.cjs');
const {sharedFiles}=require('./identity-fixture.cjs');
const assert=require('node:assert/strict');
const axePath=require.resolve('axe-core/axe.min.js');
const button=(s,name)=>s.getByRole('button',{name,exact:typeof name==='string'});
const title='Confirm the appointment time';
async function scan(page,what,selector){
  const report=await page.evaluate(async selector=>{
    const root=document.querySelector(selector);
    if(!root)throw Error('Expected task confirmation');
    await document.fonts.ready;
    const result=await window.axe.run(root,{resultTypes:['violations','incomplete']});
    const labels=items=>items.flatMap(rule=>rule.nodes.map(node=>[rule.id,node.target.join(' ')]));
    return {failed:labels(result.violations),review:labels(result.incomplete)};
  },selector);
  assert.deepEqual(report.failed,[]);
  console.log('PASS',page.viewportSize().width,what,'· axe manual checks',report.review);
}
async function verify(width) {
  const {db,ids,uid,stamp,date,now}=sharedFiles();
  db.tasks.push({...db.tasks[0],id:uid(1750),matter_id:ids.first,title,owner:'Doug',due_at:stamp(2,9),priority:'medium'});
  let reject=false;
  const intercept=async({call,reply})=>{
    if(!reject || call.table!=='tasks'||call.method!=='POST')return;
    await reply([{...call.payload,id:uid(1750)}]);
    return true;
  };
  await run(async({page,calls})=>{
    await page.addScriptTag({path:axePath});
    const create=async()=>{
      await button(page,'New task').click();
      const task=page.getByRole('dialog',{name:'New task'});
      await task.getByLabel('Task matter').selectOption(ids.first);
      await task.getByLabel('Task owner').selectOption('Doug');
      await task.getByLabel('Next action').fill(title);
      await task.getByLabel('Task due date').fill(date(2));
      await button(task,'Add Task').click();
      return task;
    };
    const notice=page.locator('.capture-receipt');
    const writes=()=>calls.filter(c=>c.method!=='GET');
    const form=await create();
    await form.waitFor({state:'hidden'});
    await notice.waitFor();
    assert.equal(writes().length,1);
    const created=writes()[0].payload;
    assert.notEqual(created.id,uid(1750));
    assert.equal(created.matter_id,ids.first);
    assert.equal(Date.parse(created.due_at),Date.parse(stamp(2,9)));
    await scan(page,'saved task','.capture-receipt');
    await button(notice,'Open saved task').click();
    const newRow=page.locator('#workspace-task-'+created.id);
    await page.locator('#workspace-task-'+created.id+':focus').waitFor();
    assert((await page.locator('#workspace-task-'+uid(1750)).innerText()).includes(title));
    await button(newRow,'Done').click();
    const completed=page.getByRole('status',{name:'Task completed'});
    await completed.waitFor();
    assert.equal(new URLSearchParams(writes()[1].query).get('id'),'eq.'+created.id);
    await scan(page,'completion','.task-receipt');
    await button(completed,'Undo task completion').click();
    await completed.waitFor({state:'hidden'});
    assert.equal(new URLSearchParams(writes()[2].query).get('id'),'eq.'+created.id);
    reject=true;
    await create();
    await page.locator('[aria-label="Task save status"]').waitFor();
    await page.getByText(/save is unconfirmed/i).first().waitFor();
    assert.equal(await notice.count(),0);
    assert.equal(await button(page,'Open saved task').count(),0);
    assert(await button(form,'Add Task').isDisabled());
    await page.keyboard.press('Escape');
    await form.waitFor({state:'hidden'});
    await scan(page,'save recovery','[aria-label="Task save status"]');
    assert.equal(writes().length,4);
    console.log('PASS',width,'· selected new ID over identical existing task, undo, incorrect receipt blocked');
  },{db,now,intercept,context:{viewport:{width,height:width===320?568:870}}});
}
(async()=>{for(const width of [390,1440,320])await verify(width)})()
  .catch(e=>{console.error(e);process.exitCode=1;});
