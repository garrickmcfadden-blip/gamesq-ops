'use strict';

const {run}=require('./smoke.cjs');
const {makeScenario}=require('../scenarios/seeds.cjs');
const scenario=makeScenario('A');
const tests=async({page:p,assert,calls})=>{
  const btn=(r,name)=>r.getByRole('button',{name,exact:typeof name==='string'});
  const enter=async client=>{
    await btn(p,'Search workspace').click();
    const picker=p.getByRole('dialog',{name:'Search workspace'});
    await picker.getByRole('combobox').fill(client);
    await picker.getByRole('option').filter({hasText:client}).first().click();
    assert.equal(await p.locator('#matter-workspace-title').innerText(),client);
  };
  const section=name=>btn(p.locator('.workspace-matter-nav'),name).click();
  const history=p.locator('#contact-timeline');
  const editor=p.locator('#matter-note-editor');
  const violations=[];
  async function check(name,expected=1) {
    const count=await p.locator(name).count();
    if(count!==expected)violations.push([name,count,expected]);
  }
  await enter('Casey Morgan');
  await check('.case-handoff');
  await check('#care-review');
  await enter('Ari Lake');
  await check('.case-handoff');
  await check('#care-review');
  if((await p.locator('.case-handoff').allInnerTexts()).join(' ').includes('Copper Trail Clinic'))violations.push('Old clinic in new handoff');
  await section('History');
  await editor.first().fill('Private fictional Ari draft');
  await enter('Jamie Park');
  await section('History');
  await editor.first().fill('Private fictional Jamie draft');
  await history.first().waitFor();
  await btn(p.locator('.note-shelf'),/Resume note · Ari Lake/).click();
  await check('#contact-timeline');
  await check('.comm-dialog');
  await check('#matter-note-editor');
  assert.equal(await p.locator('#matter-workspace-title').innerText(),'Ari Lake');
  if((await history.allInnerTexts()).join(' ').includes('rental extension'))violations.push('Other client visible');
  assert.deepEqual(violations,[],'Only one copy of every panel, belonging to the new client');
  assert.equal(await editor.inputValue(),'Private fictional Ari draft');
  await btn(p.locator('.note-shelf'),/Resume note · Jamie Park/).click();
  assert.equal(await editor.inputValue(),'Private fictional Jamie draft');
  assert.equal(await history.count(),1);
  await section('Overview');
  assert.equal(await history.count(),0);
  assert.equal(await editor.count(),0);
  assert.equal(calls.filter(c=>c.method!=='GET').length,0);
  console.log('PASS same-view switch isolates treatment, handoff, communication, date history and multi-client drafts');
};
run(tests,{db:scenario.db,now:scenario.now}).catch(e=>{console.error(e);process.exitCode=1;});
