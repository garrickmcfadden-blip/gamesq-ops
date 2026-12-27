'use strict';
// Two open crashes, the same person, same task, same due time and same owner.
// No real records. Verify the exact guarded write and the independent undo.
const {run}=require('./smoke.cjs');
const {sharedFiles}=require('./identity-fixture.cjs');
const button=(s,name)=>s.getByRole('button',{name,exact:typeof name==='string'});
async function rehearsal(width){
  const {db,ids,uid,stamp,now}=sharedFiles();
  const title='Confirm the appointment time';
  for(const [i,matter_id] of [ids.first,ids.other].entries()) {
    for(const day of [0,2]) db.tasks.push({...db.tasks[0],matter_id,
      id:uid(3500+day+i),title,owner:'Doug',due_at:stamp(day,7),status:'open'});
  }
  await run(async({page,other,assert,calls,db})=>{
    const writes=()=>calls.filter(c=>c.method!=='GET');
    const nav=name=>button(page.locator('.workspace-navigation'),name).click();
    const receipt=page.getByRole('status',{name:'Task completed'});
    const fit=async s=>assert(await s.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth));
    const rows=async (selector,n=2)=>{
      const set=page.locator(selector).filter({hasText:title});
      await set.first().waitFor();
      assert.equal(await set.count(),n);
      const november=set.filter({hasText:'AZ-4410'});
      const january=set.filter({hasText:'AZ-4404'});
      for(const [row,day,ref] of [[november,'Nov 3, 2026','000010'],[january,'Jan 19, 2027','000004']]){
        assert.equal(await row.count(),n/2);
        const item=row.first();
        await fit(item);
        const done=button(item,/Done|Mark done/i);
        const context=await done.evaluate(el=>document.getElementById(el.getAttribute('aria-describedby'))?.innerText);
        assert(context?.includes(day) && context.includes(ref),'Done needs the correct crash and file');
        assert(!(await item.innerText()).includes('AZ-0987'));
      }
      return november.first();
    };
    const act=async (target,num)=>{
      const start=writes().length;
      await button(target,/Done|Mark done/i).click();
      await receipt.waitFor();
      await fit(receipt);
      assert.match(await receipt.innerText(),/Jordan Ellis.*Nov 3, 2026.*AZ-4410.*000010/s);
      assert.doesNotMatch(await receipt.innerText(),/AZ-4404/);
      assert.match(await receipt.innerText(),num===3500 ? /Doug · Due 5\/7\/2027, 7:00/ : /Doug · Due 5\/9\/2027, 7:00/);
      assert.equal(await other.getByRole('status',{name:'Task completed'}).count(),0);
      const mark=()=>db.tasks.filter(t=>t.title===title && t.status==='done').map(t=>t.id);
      assert.deepEqual(mark(),[uid(num)]);
      const undo=button(receipt,'Undo task completion');
      assert(await undo.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }));
      await undo.click();
      await receipt.waitFor({state:'hidden'});
      assert.deepEqual(mark(),[]);
      const changes=writes().slice(start);
      assert.deepEqual(changes.map(c=>c.payload.status),['done','open']);
      for(const c of changes){
        const query=new URLSearchParams(c.query);
        assert.equal(c.method,'PATCH');
        assert.equal(c.table,'tasks');
        assert.equal(query.get('id'),'eq.'+uid(num));
        assert.equal(query.get('matter_id'),'eq.'+ids.first);
      }
    };
    const next=await rows('.assigned-row');
    const today=await rows('.commitments li');
    assert.equal(writes().length,0);
    if(process.env.MC_TASK_DEMO) {
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:process.env.MC_TASK_DEMO+'-today-'+width+'.png'});
      await next.evaluate(el=>el.scrollIntoView({block:'center'}));
      await page.screenshot({path:process.env.MC_TASK_DEMO+'-assigned-'+width+'.png'});
    }
    await act(today,3500);
    await act(next,3502);
    await next.locator('.assigned-open').click();
    await page.locator('#workspace-task-'+uid(3502)+':focus').waitFor();
    assert.match(await page.locator('.file-heading .identity-summary').innerText(),/AZ-4410/);
    await nav('Agenda');
    const agenda=await rows('.desk-meeting',4);
    const [download]=await Promise.all([
      page.waitForEvent('download'),button(agenda,'Save .ics').click(),
    ]);
    const contents=await require('node:fs/promises').readFile(await download.path(),'utf8');
    assert.match(contents,/BEGIN:VCALENDAR/);
    assert.match(contents,/SUMMARY:Mission Control - review agenda/);
    assert.doesNotMatch(contents,/Jordan|Ellis|AZ[- ]?44|appointment|File 00001|Doug/i);
    assert(!contents.includes(ids.first) && !contents.includes(ids.other));
    assert.doesNotMatch(download.suggestedFilename(),/Jordan|Ellis|AZ[- ]?44|appointment|Doug/i);
    await act(agenda,3500);
    await page.reload();
    await rows('.assigned-row');
    assert.equal(writes().length,6);
    console.log('PASS',width,'· two identical tasks in each queue, exact file, three completions and three verified reversals');
  },{db,now,role:'doug',team:true,context:{viewport:{width,height:width===320?568:850}}});
}
(async()=>{for(const width of [390,1440,320])await rehearsal(width);})()
  .catch(e=>{console.error(e);process.exitCode=1;});
