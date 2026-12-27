'use strict';
const {run}=require('./smoke.cjs');
let loseInsert=true,loseRead=true;
async function interrupt({call,db,reply}){
  if(call.table!=='matter_notes')return;
  // The insert committed, but the tab never saw the response or the first verification.
  if(call.method==='POST'&&loseInsert){
    loseInsert=false;
    db.matter_notes.unshift({...call.payload,created_at:new Date().toISOString()});
    await reply({message:'simulation: receipt missing'},502);return true;
  }
  if(call.method==='GET'&&call.query.includes('id=eq.')&&loseRead){
    loseRead=false;
    await reply({message:'simulation: read blocked'},403);return true;
  }
}
run(async({page:p,db,assert,calls,uid})=>{
  const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const text=p.getByLabel('Matter note',{exact:true});
  const open=async client=>{
    await button(p,'Search workspace').click();
    const dialog=p.getByRole('dialog',{name:'Search workspace'});
    await dialog.getByRole('combobox').fill(client);
    await dialog.getByRole('option').filter({hasText:client}).first().click();
    await button(p.locator('.workspace-matter-nav'),'History').click();
  };
  await open('Avery Lane');
  const first='  First line\n A second line with original spaces.  ';
  await text.fill(first);
  await button(p,'Add Note').click();
  await button(p,'Retry note save').waitFor();
  assert.equal(await text.inputValue(),first);
  assert.equal(await text.isEditable(),false);
  await open('Robin Fields');
  await text.fill('Keep this separate');
  await button(p,'Sign out').click();
  await button(p.getByRole('dialog',{name:'Leave unfinished notes?'}),'Cancel').click();
  await button(p,/Check note · Avery Lane/).click();
  assert.equal(await text.inputValue(),first);
  await button(p,'Retry note save').click();
  await p.getByText('Note saved.',{exact:true}).waitFor();
  assert.equal(await text.inputValue(),'');
  assert.equal(db.matter_notes.length,1);
  assert.equal(db.matter_notes[0].matter_id,uid(1));
  assert.equal(db.matter_notes[0].body,first);
  const submits=calls.filter(c=>c.table==='matter_notes'&&c.method==='POST');
  assert.equal(submits.length,2);
  assert.deepEqual(submits[0].payload,submits[1].payload);
  await button(p,/Resume note · Robin Fields/).click();
  assert.equal(await text.inputValue(),'Keep this separate');
  await button(p,'Discard note').click();
  await button(p.getByRole('dialog',{name:'Discard this draft?'}),'Discard draft').click();
  assert.equal(await text.inputValue(),'');
  assert.equal(await p.locator('.note-shelf').count(),0);
  assert.equal(db.matter_notes.length,1);
  console.log('PASS separate drafts, interrupted receipt, guarded sign-out, same-key retry, exact whitespace, discard');
},{intercept:interrupt,context:{viewport:{width:320,height:725}}}).catch(e=>{console.error(e);process.exitCode=1;});
