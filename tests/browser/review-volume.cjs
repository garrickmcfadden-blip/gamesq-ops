'use strict';
// Optional volume rehearsal in the isolated browser build. All names and dates are fictional.
const {run}=require('./smoke.cjs');
const {scenario}=require('./file-review.cjs');
const {db,now,uid,date,stamp}=scenario();
function add(i){
 const m=uid(1000+i),name='Example '+String(i).padStart(4,'0');
 db.matters.push({...db.matters[0],id:m,title:name+' · matter',client_name:name,claim_number:'Q-'+i,stage:'Treatment',statute_date:date(140)});
 db.tasks.push({id:uid(3000+i),matter_id:m,title:'Call the client',status:'open',owner:'Garrick',due_at:stamp(5),created_at:stamp(-1),priority:'medium'});
 db.activity_log.push({id:uid(5000+i),matter_id:m,activity_type:'note',created_at:now,summary:'Client conversation completed · '+date(-2)});
}
for(let i=0;i<600;i++)add(i);
run(async({page:p,assert,calls})=>{
 p.setDefaultTimeout(15000);
 const b=(scope,name)=>scope.getByRole('button',{name,exact:typeof name==='string'});
 await b(p,/^File check/).click();
 const panel=p.locator('.file-check'),work=p.locator('#review-work');
 await panel.getByRole('searchbox').fill('Example');
 await b(panel,/^Start review · 600 files/).click();
 await work.getByText('File 1 of 600').waitFor();
 await work.getByLabel('Keep my place on reload').check();
 const saved=work.getByText('Saved for today in this tab.');
 await saved.waitFor();
 await b(work,/^Check saved data/).click();
 await work.getByText('File 2 of 600').waitFor();
 await b(work,'Set aside').click();
 await work.getByText('File 3 of 600').waitFor();
 await saved.waitFor();
 const third=await work.locator('article h4').innerText();
 const count=work.locator('.review-counts');
 assert.match(await count.innerText(),/1 checked\s*1 set aside\s*598 to check/);
 add(600);
 db.matters.reverse();
 await p.reload();
 await b(p,/Return to review/).click();
 await work.getByText('File 3 of 600').waitFor();
 assert.equal(await work.locator('article h4').innerText(),third);
 assert.match(await count.innerText(),/1 checked\s*1 set aside\s*598 to check/);
 await b(work,'Summary').click();
 assert.equal(await work.locator('.review-reopen').count(),12);
 await b(work,/^Show more/).click();
 assert.equal(await work.locator('.review-reopen').count(),24);
 assert(!calls.some(c=>c.method!=='GET'));
 console.log('PASS 600-file filtered review, 601st arrival, reload and original third position, no writes.');
},{db,now,context:{viewport:{width:390,height:844}},pageSize:120}).catch(e=>{console.log(e);process.exitCode=1});
