'use strict';
const {run}=require('./smoke.cjs');
const {scenario}=require('./file-review.cjs');
const button=(scope,name)=>scope.getByRole('button',{name,exact:typeof name==='string'});
const key='mission-control.review-bookmark.v1';
const stored=page=>page.evaluate(k=>sessionStorage.getItem(k),key);

async function exercise(width) {
  const {db,uid,now,date}=scenario();
  await run(async({page,other,calls,assert,advance})=>{
    const panel=page.locator('.file-check');
    const work=page.locator('#review-work');
    const remember=work.getByLabel('Keep my place on reload');
    const saved=work.getByText('Saved for today in this tab.');
    const file=button(page,/^File check/);
    await file.click();
    await button(panel,/^Start review · 12/).click();
    assert(!await remember.isChecked());
    assert.equal(await stored(page),null);
    await page.reload();
    await file.click();
    await button(panel,/^Start review · 12/).click();
    await remember.check();
    await saved.waitFor();
    const initial=await stored(page);
    assert(initial);
    await button(work,/^Check saved data/).click();
    await work.getByText('File 2 of 12').waitFor();
    await button(work,'Set aside').click();
    await work.getByText('File 3 of 12').waitFor();
    await saved.waitFor();
    const name=await work.locator('article h4').innerText();
    const raw=await stored(page);
    assert(raw && raw!==initial);
    for(const part of [uid(10),uid(901),'Quinn','Fox','4410-','Garrick','Discovery','2027-',name]){
      assert(!raw.includes(part));
    }
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null);
    await other.evaluate(([k,v])=>sessionStorage.setItem(k,v),[key,raw]);
    await other.reload();
    await other.locator('.workspace-navigation').waitFor();
    assert.equal(await stored(other),null);
    assert.equal(await button(other,/review$/i).filter({hasText:'Return to review'}).count(),0);
    const resume=button(page,/Return to review/);
    await page.reload();
    await resume.click();
    await work.getByText('File 3 of 12').waitFor();
    assert.equal(await work.locator('article h4').innerText(),name);
    assert.match(await work.locator('.review-counts').innerText(),/1 checked\s*1 set aside/i);
    db.tasks.find(t=>t.matter_id===uid(10)).owner='Doug';
    await page.reload();
    await resume.click();
    await work.getByText('File 3 of 12').waitFor();
    assert.match(await work.locator('.review-counts').innerText(),/0 checked\s*1 set aside/i);
    await button(work,'Summary').click();
    const changed=work.locator('.review-reopen').filter({hasText:'Quinn Fox'});
    assert.match(await changed.innerText(),/Changed/);
    await changed.click();
    await work.getByText(/This file changed/).waitFor();
    await remember.uncheck();
    assert.equal(await stored(page),null);
    await remember.check();
    await saved.waitFor();
    await button(work,'Summary').click();
    await button(work,'End review').click();
    await button(work,'Clear progress').click();
    assert.equal(await stored(page),null);
    await button(panel,/^Start review/).click();
    await remember.check();
    await saved.waitFor();
    await advance(date(1)+'T11:15:00-07:00');
    await page.waitForFunction(k=>!sessionStorage.getItem(k),key);
    assert(!await remember.isChecked());
    await remember.check();
    await saved.waitFor();
    await button(page,'Sign out').click();
    await page.getByLabel('Work email').waitFor();
    assert.equal(await stored(page),null);
    assert(!calls.some(c=>c.method!=='GET'));
  },{db,now,team:true,context:{viewport:{width,height:846}}});
}

async function unavailable(){
  const {db,now}=scenario();
  await run(async({page,calls,assert})=>{
    await page.evaluate(k=>{
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(name,val){
        if(name===k)throw new Error('Storage full');
        return set.call(this,name,val);
      };
    },key);
    await button(page,/^File check/).click();
    await button(page,/^Start review/).click();
    await page.getByLabel('Keep my place on reload').check();
    await page.getByText(/Could not save your place/).waitFor();
    assert.equal(await stored(page),null);
    await button(page,'Set aside').click();
    await page.getByText('File 2 of 12').waitFor();
    assert(!calls.some(c=>c.method!=='GET'));
  },{db,now});
}

(async()=>{
  for(const width of [1440,390]) await exercise(width);
  await unavailable();
})().catch(e=>{console.error(e);process.exitCode=1;});
