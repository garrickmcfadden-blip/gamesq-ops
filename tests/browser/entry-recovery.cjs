'use strict';
// Verify actual rendered fields survive failures. All data and writes here
// are in the intercepted fictional backend, including the fake lost receipt.
const {run}=require('./smoke.cjs');
const btn=(p,name)=>p.getByRole('button',{name,exact:typeof name==='string'});
const field=(p,name)=>p.getByLabel(name,{exact:true});
const section=(p,name)=>btn(p.locator('.workspace-matter-nav'),name).click();
const file=p=>btn(p.locator('.workspace-navigation'),'Case file').click();
const phone={viewport:{width:390,height:844}};
const forms=[
  ['contacts','Details','Name','Add Contact','Retry contact'],
  ['waiting_items',/^Tasks/,'Subject','Add Waiting Item','Retry waiting item'],
  ['money_items','Money','Status','Add Money Item','Retry money item'],
];
(async()=>{
 for(const lost of [false,true]){
  const attempted=new Set(),unavailable=new Set();
  await run(async({page:p,calls,assert,db,uid})=>{
   await file(p);
   for(const [table,tab,label,save,retry] of forms){
     await section(p,tab);
     const val='Draft for test '+label;
     await field(p,label).fill(val);
     if(table==='money_items')await field(p,'Amount').fill('0');
     await btn(p,save).click();
     const notice=p.locator('.entry-warning[role=alert]');
     await notice.waitFor();
     assert.equal(await field(p,label).inputValue(),val);
     assert.equal(await field(p,label).isDisabled(),true);
     const first=calls.find(c=>c.method==='POST'&&c.table===table).payload;
     assert.equal(first.matter_id,uid(1));assert(first.id);
     assert.equal(db[table].filter(r=>r.id===first.id).length,lost?1:0);
     await btn(p,retry).click();
     await notice.waitFor({state:'hidden'});
     await btn(p,save).waitFor();
     assert.equal(await field(p,label).inputValue(),'');
     const ids=calls.filter(c=>c.method==='POST'&&c.table===table).map(c=>c.payload.id);
     assert.deepEqual(ids,[first.id,first.id]);assert.equal(db[table].filter(r=>r.id===first.id).length,1);
     assert.equal(db[table].find(r=>r.id===first.id).matter_id,uid(1));
     if(table==='money_items')assert.equal(db[table].find(r=>r.id===first.id).amount,0);
     assert(await p.evaluate(()=>innerWidth>=document.documentElement.scrollWidth));
   }
   console.log('PASS retained all three drafts with stable IDs after '+(lost?'unavailable write receipt':'rejected insert'));
  },{context:phone,intercept:async({call,db,reply})=>{
    const {table,method,payload}=call;
    if(!forms.some(f=>f[0]===table))return false;
    if(method==='POST'&&!attempted.has(table)){
      attempted.add(table);
      if(lost){unavailable.add(table);db[table].unshift({...payload});}
      await reply({message:'Fictional rejection'},503);return true;
    }
    if(method==='GET'&&unavailable.delete(table)){await reply([],200);return true;}
  }});
 }
 await run(async({page:p,assert,calls,db})=>{
   await file(p);await section(p,'Money');
   await field(p,'Status').fill('Validate payment');
   await field(p,'Amount').fill('23,500.00');
   await btn(p,'Add Money Item').click();
   await p.getByText('Validate payment',{exact:true}).waitFor();
   await btn(p.locator('.workspace-client-card'),'Edit').first().click();
   for(const bad of ['23,5OO.00','$','23,50','23.500,00','19.999','1e5']){
     await field(p,'Amount').fill(bad);
     await p.getByRole('alert').filter({hasText:'Enter a dollar amount'}).waitFor();
     assert(await btn(p,'Save Money Item').isDisabled());
     assert.equal(db.money_items[0].amount,23500);
     assert.equal(calls.filter(c=>c.method==='PATCH').length,0);
   }
   await field(p,'Amount').fill('');await btn(p,'Save Money Item').click();
   await btn(p,'Add Money Item').waitFor();assert.equal(db.money_items[0].amount,null);
   await section(p,'Details');
   const projected=p.getByLabel('Projected Value',{exact:false});
   await projected.fill('23,50');await projected.blur();
   assert(await p.locator('input[aria-invalid=true]').count()>=1);
   assert.equal(calls.filter(c=>c.table==='matters'&&c.method==='PATCH').length,0);
   await projected.fill('0');await projected.blur();await p.getByText('Matter changes saved.',{exact:true}).waitFor();
   assert.equal(db.matters[0].projected_value,0);
   await projected.fill('');await projected.blur();await p.waitForLoadState('networkidle');
   await p.waitForFunction(()=>!document.querySelector('.write-indicator:not(.saved)'));
   assert.equal(db.matters[0].projected_value,null);
   console.log('PASS incorrect currency, explicit zero and missing amounts stay distinct in payments and projections');
 },{context:phone});
 await run(async({page:p,assert,db,date,uid})=>{
   await btn(p,'New task').click();
   const dialog=p.getByRole('dialog',{name:'New task'});
   await field(dialog,'Task matter').selectOption(uid(1));
   await field(dialog,'Next action').fill('Collect copy after lunch');
   await field(dialog,'Task due date').fill(date(2));
   await field(dialog,'Task due time').fill('14:15');
   await btn(dialog,'Add Task').click();
   await dialog.waitFor({state:'hidden'});
   assert.equal(db.tasks[0].due_at,date(2)+'T21:15:00.000Z');
   assert.equal(db.tasks[0].matter_id,uid(1));
   console.log('PASS chosen local task time through global capture');
 },{context:phone});
})().catch(error=>{console.error(error);process.exitCode=1});
