const {run}=require('./smoke.cjs');
const waitForText=(page,text)=>page.getByText(text,{exact:false}).first().waitFor({state:'visible'});
const noOverflow=async(page,assert)=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Page overflow');
(async()=>{
await run(async({page:p,db,calls,assert,uid,date})=>{
 const list=p.locator('.daily-brief');
 assert.equal(await list.locator('.brief-row').count(),5);
 assert.equal(await p.getByText('Archived task sentinel').count(),0);
 assert.equal(await p.getByText('Completed task sentinel').count(),0);
 assert.equal(await list.getByText('Closed task sentinel').count(),0);
 assert.equal(await p.getByText('Closed task sentinel').count(),1);
 assert((await list.locator('.brief-top').innerText()).includes('due today'));
 await p.getByRole('button',{name:'New task',exact:true}).click();
 assert.equal(await p.getByLabel('Task matter',{exact:true}).inputValue(),'');
 assert.equal(await p.getByRole('button',{name:'Add Task',exact:true}).isDisabled(),true);
 await p.keyboard.press('Escape');
 await list.getByRole('button',{name:/Client calls/}).click();
 await list.getByRole('button',{name:/Robin Fields/}).click();
 await waitForText(p,'What choices have you had');
 assert.equal(await p.getByLabel('Reminder for Garrick').inputValue(),'Client check-in');
 await list.getByText('Questions for this stage').click();
 await waitForText(p,'What was ordinary for this person');
 const log=async kind=>{
  await p.getByLabel('Activity to record').selectOption(kind);
  await p.getByRole('button',{name:'Log activity'}).click();
  await waitForText(p,'Saved to activity');
  await p.waitForFunction(()=>document.querySelector('.brief-controls select').value==='');
 };
 await log('attempted');
 assert.equal(await list.locator('.brief-row').count(),5);
 assert((await list.locator('.brief-tabs').innerText()).match(/Client calls\s*5/i));
 await log('reached');
 assert((await list.locator('.brief-tabs').innerText()).match(/Client calls\s*4/i));
 assert.equal(db.activity_log[0].matter_id,uid(2));
 assert.equal(db.activity_log[0].summary,'Client conversation completed · '+date());
 assert.equal(db.tasks[0].status,'open');
 await p.getByLabel('Activity to record').selectOption('reached');
 assert(await p.getByRole('button',{name:'Log activity'}).isDisabled());
 await p.getByRole('button',{name:/Use next check-in date/}).click();
 assert.equal(await p.getByLabel('Due at 9 AM local').inputValue(),date(14));
 await p.getByRole('button',{name:'Set reminder'}).click();
 await waitForText(p,'saved for Garrick');
 assert.equal(db.tasks[0].owner,'Garrick');assert.equal(db.tasks[0].due_at,date(14)+'T16:00:00.000Z');
 assert.equal(db.tasks[0].matter_id,uid(2));
 await p.getByLabel('Due at 9 AM local').fill(date(14));
 assert(await p.getByRole('button',{name:'Set reminder'}).isDisabled());
 await p.reload({waitUntil:'networkidle'});
 assert((await list.locator('.brief-tabs').innerText()).match(/Client calls\s*4/i));
 await list.getByRole('button',{name:/Robin Fields/}).click();
 await waitForText(p,'Next check-in');
 await p.getByRole('button',{name:/Open matter/}).click();
 await waitForText(p,'Client contact');
 assert((await p.locator('#matter-workspace-title').innerText()).includes('Robin Fields'));
 assert.equal(await p.getByRole('link',{name:/602-555-0101/}).first().getAttribute('href'),'tel:6025550101');
 assert.equal(calls.filter(c=>c.method==='POST').length,3);
 assert(!calls.some(c=>['DELETE','PATCH'].includes(c.method)));
});
await run(async({page:p,calls,assert})=>{
 assert.equal(await p.locator('.daily-brief').count(),0);
 assert.equal(await p.getByText('Daily Action Queue',{exact:true}).count()>=1,true);
 assert(!calls.some(c=>c.method!=='GET'));
},{role:'doug'});
await run(async({page:p,assert})=>{
 await noOverflow(p,assert);
 await p.getByLabel('Search brief').fill('Sam Val');
 await p.locator('.brief-line').click();
 await noOverflow(p,assert);
 assert.equal(await p.locator('.brief-line').count(),1);
 await p.getByLabel('Search brief').fill('unmatched');await waitForText(p,'No matching matters');
},{context:{viewport:{width:375,height:820}}});
await run(async({page:p,assert,calls})=>{
 assert.equal(await p.locator('.daily-brief .brief-row').count(),5);
 assert(calls.some(c=>c.table==='matters'&&c.query.includes('offset=6')));
 assert.equal(await p.getByText('Closed task sentinel').count(),1);
},{pageSize:2});
let failed=false;
await run(async({page:p,assert})=>{
 await waitForText(p,'Could not load the workspace');
 assert.equal(await p.locator('.daily-brief').count(),0);
 assert.equal(await p.getByText('No tasks or events are due today.').count(),0);
 await p.getByRole('button',{name:'Retry loading'}).click();
 await waitForText(p,'Who needs you today?');
},{intercept:({call,reply})=>{if(!failed&&call.table==='matters'){failed=true;return reply({message:'fixture fails'},403).then(()=>true)}}});
await run(async({page:p,assert,calls})=>{
 await p.locator('.brief-line').filter({hasText:'Avery Lane'}).click();
 await p.getByLabel('Activity to record').selectOption('reached');
 await p.getByRole('button',{name:'Log activity'}).click();
 await waitForText(p,'Activity save unconfirmed.');
 assert(await p.getByRole('button',{name:'Log activity'}).isDisabled());
 assert.equal(calls.filter(c=>c.method==='POST').length,1);
 assert((await p.locator('.brief-tabs').innerText()).match(/Client calls\s*5/i));
},{intercept:({call,reply})=>{if(call.table==='activity_log'&&call.method==='POST')return reply([]).then(()=>true)}});
await run(async({page:p,calls,assert})=>{
 await waitForText(p,'Mission Control Sign-In');assert(!calls.length);
},{role:'anonymous'});
})().catch(err=>{console.error(err);process.exitCode=1});
