'use strict';
const {run}=require('./smoke.cjs');
const {sharedFiles}=require('./identity-fixture.cjs');
const button=(scope,name)=>scope.getByRole('button',{name,exact:typeof name==='string'});

async function compare(width){
  const {db,ids,now,date}=sharedFiles();
  await run(async({page,other,calls,assert})=>{
    const writes=()=>calls.filter(c=>c.method!=='GET');
    const fit=async element=>assert(await element.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth));
    const panel=page.locator('.file-check');
    const search=panel.getByRole('searchbox');
    await button(page,/^File check/).click();
    await button(panel,/^Shared details 3$/).click();
    assert.equal(await panel.getByRole('article').count(),3);
    await search.fill('000010');
    const current=panel.getByRole('article');
    assert.equal(await current.count(),1);
    assert.match(await current.innerText(),/Nov 3, 2026/);
    assert.match(await current.innerText(),/AZ-4410/);
    await button(panel,/^Start review/).click();
    const work=panel.locator('#review-work');
    await work.getByText('File 1 of 1').waitFor();
    const opener=button(work,/^Compare files/);
    await opener.focus();
    await page.keyboard.press('Enter');
    const comparison=page.getByRole('dialog',{name:'Compare files',exact:true});
    const rows=comparison.locator('.compare-line');
    const selected=comparison.locator('[data-current=true]');
    await comparison.waitFor();
    await fit(comparison);
    assert.equal(await rows.count(),5);
    assert.match(await comparison.innerText(),/4 other files · 2 open/);
    assert.equal(await selected.count(),1);
    assert.match(await selected.innerText(),/Jordan Ellis/);
    assert.match(await selected.innerText(),/AZ-4410/);
    assert.match(await selected.innerText(),/Nov 3, 2026/);
    assert.match(await selected.innerText(),/000010/);
    for(const [id,name,claim,relation,status] of [
      [ids.family,'Morgan Ellis','AZ 4410','Same claim','Active'],
      [ids.other,'Jordan Ellis','AZ-4404','Same name','Active'],
      [ids.closed,'Casey Ellis','AZ4410','Same claim','Closed'],
      [ids.archive,'Jordan Ellis','AZ-0987','Same name','Archived'],
    ]){
      const row=rows.filter({hasText:id.slice(-6)});
      const label=await row.innerText();
      for(const part of [name,claim,relation,status])assert(label.includes(part),part+' missing');
    }
    if(width<450){
      const proof=await comparison.evaluate(el=>{
        el.scrollTop=el.scrollHeight;
        const pinned=el.querySelector('[data-current=true]').getBoundingClientRect();
        const last=el.querySelector('.compare-list .compare-line:last-of-type');
        if(!last.innerText.includes('Archived'))throw Error('Expected the final archived record.');
        const final=last.getBoundingClientRect();
        const frame=el.getBoundingClientRect();
        return [pinned.top>=frame.top,pinned.bottom<=frame.bottom,final.top>=pinned.bottom,final.bottom<=frame.bottom];
      });
      assert.deepEqual(proof,[true,true,true,true]);
    }
    assert.equal(await comparison.locator('input,textarea,select').count(),0);
    assert.equal(await comparison.locator('a[href]').count(),0);
    await page.keyboard.press('Escape');
    await comparison.waitFor({state:'hidden'});
    assert(await opener.evaluate(el=>el===document.activeElement));
    await opener.click();
    await button(comparison,'Close').click();
    assert.equal(await work.locator('article').count(),1);
    assert.match(await work.innerText(),/0 checked/);
    assert.equal(await button(other,/^File check|^Compare files/).count(),0);
    assert.equal(writes().length,0);
    const task=page.getByRole('dialog',{name:'New task'});
    await button(page,'New task').click();
    const matter=task.getByLabel('Task matter');
    assert.equal(await matter.locator('option[value="'+ids.archive+'"],option[value="'+ids.closed+'"]').count(),0);
    const names=await matter.locator('option').filter({hasText:'Jordan Ellis'}).allTextContents();
    assert.equal(new Set(names).size,2);
    assert.deepEqual(names.map(n=>n.slice(0,6)).sort(),[ids.other.slice(-6),ids.first.slice(-6)]);
    assert(names.some(n=>n.includes('Jan 19, 2027') && n.includes('AZ-4404')));
    assert(names.some(n=>n.includes('Nov 3, 2026') && n.includes('AZ-4410')));
    const detail=task.locator('.task-file-identity');
    for(const [id,expected] of [[ids.first,'AZ-4410'],[ids.other,'AZ-4404'],[ids.family,'AZ 4410'],[ids.first,'AZ-4410']]){
      await matter.selectOption(id);
      assert((await detail.innerText()).includes(expected));
      assert((await detail.innerText()).includes(id.slice(-6)));
      await fit(task);
    }
    await task.getByLabel('Next action').fill('Confirm the appointment time');
    await task.getByLabel('Task owner').selectOption('Doug');
    await task.getByLabel('Task due date').fill(date(1));
    assert.equal(writes().length,0);
    await button(task,'Add Task').click();
    await task.waitFor({state:'hidden'});
    const receipt=page.locator('.desk-success').filter({hasText:'Task saved'});
    await receipt.waitFor();
    assert.match(await receipt.innerText(),/Doug.*Jordan Ellis.*Nov 3, 2026.*AZ-4410.*000010/s);
    assert.equal(writes().length,1);
    const [only]=writes();
    assert.equal(only.method,'POST');
    assert.equal(only.table,'tasks');
    assert.equal(only.payload.matter_id,ids.first);
    assert.equal(only.payload.owner,'Doug');
    assert.equal(only.payload.title,'Confirm the appointment time');
    await fit(receipt);
    assert(!page.url().includes('Ellis'));
    assert.match(await receipt.innerText(),/Confirm the appointment time/);
    assert.match(await receipt.innerText(),/Due .*2027.*9:00/);
    await button(receipt,'Open saved task').click();
    await receipt.waitFor({state:'hidden'});
    const saved=page.locator('#workspace-task-'+only.payload.id);
    await page.locator('#workspace-task-'+only.payload.id+':focus').waitFor();
    assert.match(await saved.innerText(),/Confirm the appointment time/);
    const heading=await page.locator('.file-heading .identity-summary').innerText();
    assert.match(heading,/AZ-4410/);
    assert.doesNotMatch(heading,/AZ-4404/);
    assert.equal(writes().length,1);
    await other.reload();
    await button(other,'New task').click();
    const staff=other.getByRole('dialog',{name:'New task'});
    await staff.getByLabel('Task matter').selectOption(ids.other);
    assert.match(await staff.locator('.task-file-identity').innerText(),/AZ-4404/);
    assert.doesNotMatch(await staff.innerText(),/AZ-0987|Casey Ellis/);
    assert.equal(await button(other,/^Compare files/).count(),0);
    assert.equal(writes().length,1);
  },{db,now,team:true,context:{viewport:{width,height:width===320?680:850}}});
}
(async()=>{for(const width of [1440,390,320])await compare(width);})()
  .catch(e=>{console.error(e);process.exitCode=1;});
