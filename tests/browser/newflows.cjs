const {run}=require('./smoke.cjs');
const path=require('path');
const nav=(p,s)=>p.locator('.workspace-navigation').getByRole('button',{name:s,exact:true}).click();
const sect=(p,s)=>p.locator('.workspace-matter-nav').getByText(s,{exact:true}).click();
const assert=require('node:assert/strict');
(async()=>{
 await run(async({page:p,calls})=>{
  await nav(p,'Case file'); await sect(p,'Money');
  const form=p.locator('.net-comparison'), fields=form.getByRole('textbox');
  assert.equal(await fields.count(),10);
  const dollars=['25000','29000','7500','10500','500','1200','1000','1200','0','0'];
  for (let i=0;i<10;i++)await fields.nth(i).fill(dollars[i]);
  assert.match(await form.innerText(),/\$16,000.00/);assert.match(await form.innerText(),/\$100.00 higher/);
  await fields.nth(9).clear();assert.match(await form.innerText(),/Incomplete/);
  await sect(p,'History');await sect(p,'Money');assert.equal(await fields.nth(0).inputValue(),'');
  await sect(p,'Overview');
  await p.getByLabel('More matter actions').click();
  await p.getByRole('button',{name:'Archive Matter',exact:true}).click();
  await p.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();
  await p.getByRole('link',{name:'Add contact'}).click();
  await p.locator('#matter-add-contact input').first().waitFor();
  await nav(p,'Firm review');await p.getByRole('button',{name:/Urgent items/}).click();
  assert.match(await p.locator('.desk-payments').first().innerText(),/Robin Fields/);
  await nav(p,'Matters');
  await p.getByRole('button',{name:'Filters',exact:true}).click();
  await p.getByLabel('Stage filter').selectOption('Treatment');
  assert.equal(await p.locator('.workspace-directory tbody tr').count(),2);
  assert(!calls.some(c=>c.method!=='GET'));
  console.log('PASS phone net comparison, clearance, archive cancellation, contacts, drilldown and filters.');
 },{context:{viewport:{width:390,height:844}}});
 await run(async({page:p,calls})=>{
  await nav(p,'Case file');await sect(p,'Money');assert.equal(await p.locator('.net-comparison').count(),0);
  assert(!calls.some(c=>c.method!=='GET'));
 },{role:'doug'});
})().catch(e=>{console.error(e);process.exitCode=1});
