'use strict';
// One selection survives repairs, navigation, delayed reads and a competing edit.
// Only the two deliberate corrections in the last section should write anything.
const {run}=require('./smoke.cjs');
const {makeScenario}=require('../scenarios/seeds.cjs');
const button=(scope,name)=>scope.getByRole('button',{name,exact:typeof name==='string'});
const writes=calls=>calls.filter(c=>c.method!=='GET');

function scenario(){
  const seed=makeScenario('A');
  const {db,uid,date,now}=seed;
  db.activity_log.push({id:uid(948),matter_id:uid(10),created_at:now,activity_type:'note',
    summary:'Client conversation completed · '+date(-4)});
  return seed;
}
async function trial(width){
  const {db,uid,now,date}=scenario();
  const task=db.tasks.find(t=>t.matter_id===uid(10));
  const repair=db.tasks.find(t=>t.matter_id===uid(2));
  let fail=false;
  let release,started;
  const waiting=new Promise(resolve=>{started=resolve;});
  const intercept=async({call,reply})=>{
    if(fail==='delay' && call.table==='tasks'){
      await new Promise(resolve=>{release=resolve;started();});
      return false;
    }
    if(fail===true && call.table==='matter_milestones'){
      await reply({message:'Unavailable'},403);
      return true;
    }
  };
  await run(async({page,other,calls,assert})=>{
    page.setDefaultTimeout(5000);
    const panel=page.locator('.file-check');
    const work=page.locator('#review-work');
    const count=work.locator('.review-counts');
    const fit=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const check=button(work,/^Check saved data/);
    const setAside=button(work,'Set aside');
    const route=button(page,/^File check/);
    const summary=button(work,'Summary');
    const end=async()=>{
      await button(work,'End review').click();
      await button(work,'Clear progress').click();
      await work.waitFor({state:'hidden'});
    };
    assert.equal(await button(other,/^File check/).count(),0);
    await route.click();
    await button(panel,/^Task gaps/).click();
    await button(panel,'Start review · 7 files with task gaps').click();
    await work.getByText('File 1 of 7').waitFor();
    await summary.click();
    assert.equal(await work.locator('.review-reopen').count(),7);
    await end();
    await button(panel,/^All open/).click();
    await button(panel,/^Start review · 12/).click();
    await work.getByText('File 1 of 12').waitFor();
    await fit();
    assert.match(await work.innerText(),/Quinn Fox/);
    assert.match(await work.innerText(),/Last completed conversation/i);
    assert.match(await work.innerText(),/Logged in History · May 7, 2027/);
    for(const control of [check,setAside]){
      const rect=await control.boundingBox();
      assert(rect && rect.y>=0 && rect.y+rect.height<=page.viewportSize().height && rect.height>=44,'Review controls in view');
    }
    assert(await check.isEnabled());
    await button(work,'History').click();
    await page.locator('#contact-timeline').waitFor();
    await button(page,/Return to review/).click();
    await page.locator('#review-work:focus').waitFor();
    await button(work,'Log conversation').click();
    await setAside.click();
    await work.getByText('Finish or cancel the conversation entry first.').waitFor();
    await button(work,'Cancel').click();
    assert.match(await work.innerText(),/Quinn Fox/);
    task.owner='Doug';
    const start=calls.length;
    await check.click();
    await work.getByText(/Saved data differs.*tasks or next step/i).waitFor();
    const reads=calls.slice(start);
    assert.deepEqual(reads.map(c=>c.table).sort(),['activity_log','matter_milestones','matters','tasks']);
    assert(reads.every(c=>c.method==='GET' && c.query.includes(uid(10)) && !/client_name=eq|notes|Quinn|Garrick/.test(c.query)));
    assert.match(await count.innerText(),/^0 checked/i);
    task.owner='Garrick';
    const note=db.activity_log.find(e=>e.id===uid(948));
    note.created_at=date(-1);
    await check.click();
    await work.getByText(/Saved data differs.*client contact/i).waitFor();
    note.created_at=now;
    fail='delay';
    await check.click();
    await Promise.race([waiting,new Promise((_,reject)=>setTimeout(()=>reject(Error('No task read')),3500).unref())]);
    await button(work,'Cancel check').click();
    fail=true;
    release();
    await work.getByText(/Check canceled/).waitFor();
    assert.match(await count.innerText(),/^0 checked/i);
    await check.click();
    await work.getByText(/Saved data could not be checked/).waitFor();
    assert.match(await count.innerText(),/^0 checked/i);
    fail=false;
    await check.click();
    await work.getByText('File 2 of 12').waitFor();
    assert.match(await count.innerText(),/^1 checked/i);
    assert(await check.isDisabled());
    const second=await work.locator('article h4').innerText();
    await setAside.click();
    await work.getByText('File 3 of 12').waitFor();
    await summary.click();
    await button(work,'Show checked').click();
    assert.match(await work.innerText(),/Quinn Fox/);
    await work.locator('.review-reopen').filter({hasText:second}).click();
    await work.getByText('File 2 of 12').waitFor();
    await button(work,'Back to list').click();
    await button(panel,/^Task gaps/).click();
    await panel.getByRole('searchbox').fill('4402');
    await button(panel,'Resume review').click();
    await work.getByText('File 2 of 12').waitFor();
    assert.equal(await work.locator('article h4').innerText(),second);
    await summary.click();
    await button(work,'End review').click();
    await button(work,'Keep reviewing').click();
    await end();
    assert.equal(writes(calls).length,0);
    await button(panel,/^Start review · 1 file with task gaps$/).click();
    await work.getByText('File 1 of 1').waitFor();
    assert.match(await work.innerText(),/Tayler Reed/);
    assert(await check.isDisabled());
    await work.locator('.task-plan-open').click();
    const dialog=page.locator('.task-plan-dialog');
    await dialog.getByLabel('Due date',{exact:true}).fill(date(0));
    await button(dialog,'Review changes').click();
    assert.equal(writes(calls).length,0);
    await button(dialog,'Save changes').click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(repair.due_at,date(0)+'T16:00:00.000Z');
    assert.match(await work.innerText(),/Tayler Reed/);
    assert(await check.isDisabled());
    await button(work,'Log conversation').click();
    await work.getByLabel('Actual conversation date').fill(date(-1));
    await button(work,'Confirm date').click();
    await work.getByText(/Saved to history/).waitFor();
    await fit();
    await check.click();
    await work.getByText('Every file in this list was checked.').waitFor();
    assert.match(await count.innerText(),/^1 checked/i);
    await fit();
    await end();
    await panel.getByText(/0 of 12 open/).waitFor();
    assert.deepEqual(writes(calls).map(c=>[c.method,c.table]),[['PATCH','tasks'],['POST','activity_log']]);
    assert(db.activity_log.some(e=>e.matter_id===uid(2)&&e.summary==='Client conversation completed · '+date(-1)));
    assert(!page.url().includes('4402'));
    assert.equal(await button(other,/^Return to review|^Start review/).count(),0);
  },{db,now,team:true,intercept,context:{viewport:{width,height:width===320?710:850}}});
}

// Check the actual focused controls for occlusion by the mobile action bar.
async function keyboard(){
  const {db,now}=scenario();
  await run(async({page,calls,assert})=>{
    await button(page,/^File check/).click();
    await button(page,/^Start review/).click();
    const review=page.locator('#review-work');
    for(const [width,height] of [[320,568],[320,710],[375,720],[390,844],[430,932],[768,856],[1440,900]]){
      await page.setViewportSize({width,height});
      await review.evaluate(el=>{el.focus();el.scrollIntoView({block:'start'});});
      const seen=[];
      for(let i=0;i<18;i++){
        await page.keyboard.press('Tab');
        const item=await review.evaluate(async el=>{
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const focus=document.activeElement;
          if(!el.contains(focus))return;
          const r=focus.getBoundingClientRect();
          const visible=[r.top+5,r.top+r.height/2,r.bottom-5].every(y=>
            focus.contains(document.elementFromPoint(r.left+r.width/2,y)));
          return {visible,label:focus.innerText||focus.type};
        });
        if(!item)break;
        assert(item.visible,'Obscured '+item.label+' at '+width+'×'+height);
        seen.push(item.label);
      }
      for(const action of ['History','Open tasks','Set aside','Check saved data & next','checkbox']) {
        assert(seen.includes(action),'Missing keyboard action '+action);
      }
    }
    assert(!calls.some(c=>c.method!=='GET'));
  },{db,now,context:{reducedMotion:'reduce'}});
}

if(require.main===module)(async()=>{
  await keyboard();
  for(const width of [1440,390,320]) await trial(width);
})().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={scenario};
