'use strict';
const {run}=require('./smoke.cjs');

const scenario=async({page:p,assert,calls})=>{
  const b=(r,name)=>r.getByRole('button',{name,exact:true});
  const nav=name=>b(p.locator('.workspace-navigation'),name).click();
  const section=name=>b(p.locator('.workspace-matter-nav'),name).click();
  await nav('Case file');
  assert.equal(await p.locator('#matter-workspace-title').innerText(),'Avery Lane');
  await section('Details');
  await p.getByLabel('Name',{exact:true}).fill('Private Avery draft');
  await section('Dates & records');
  await p.getByPlaceholder('Event title').fill('Private meeting');
  await b(p,'Add Event').click();
  await p.getByText(/This file is unavailable/).waitFor();
  assert.equal(await p.locator('#matter-workspace-title').count(),0);
  assert.equal(await p.locator('#event-editor').count(),0);
  await b(p,'Search workspace').click();
  const dialog=p.getByRole('dialog',{name:'Search workspace'});
  await dialog.getByRole('combobox').fill('Robin Fields');
  await dialog.getByRole('option').filter({hasText:'Robin Fields'}).first().click();
  const confirm=p.getByRole('dialog',{name:'Switch matters?'});
  await confirm.waitFor();
  assert((await confirm.innerText()).includes('the unavailable file'));
  await b(confirm,'Discard draft and switch').click();
  await section('Details');
  assert.equal(await p.getByLabel('Name',{exact:true}).inputValue(),'');
  await section('Dates & records');
  assert.equal(await p.getByPlaceholder('Event title').inputValue(),'');
  assert.equal(calls.filter(c=>c.method!=='GET').length,1);
  console.log('PASS missing file never transfers a draft to the next client');
};
run(scenario,{intercept:async({call,db,reply})=>{
 if(call.method==='POST'&&call.table==='events'){
   db.matters=db.matters.filter(m=>m.id!==call.payload.matter_id);
   await reply({message:'Mock unavailable file'},403);return true;
 }
}}).catch(e=>{console.error(e);process.exitCode=1;});
