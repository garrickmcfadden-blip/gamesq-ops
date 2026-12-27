'use strict';
// Isolated, read-only rehearsal with fictional files only. Preserve match
// context even when the second file is filtered out of the current view.
const {run,fixture,uid}=require('./smoke.cjs');
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const navigate=(p,name)=>button(p.locator('.workspace-navigation'),name).click();

function matchingFiles() {
  const db=fixture();
  const cases=[
    ['Robin Miles','QA-0401','2025-02-07'],
    ['Robin Miles','QA-0412','2025-02-17'],
    ['Jules Miles','qa / 0412','2025-02-17'],
    ['Nico Carter','TBD','2025-02-29'],
    ['Ari Jones','QA-0405','2025-04-10'],
    ['Nico Carter','ARCHIVE-ONLY','2020-01-01'],
    ['','QA-0405',null],
  ];
  cases.forEach(([client_name,claim_number,incident_date],i)=>{
    Object.assign(db.matters[i],{client_name,claim_number,incident_date,title:'Library intersection'});
    db.contacts[i].name=client_name;
  });
  for(const task of db.tasks.filter(t=>[uid(1),uid(2)].includes(t.matter_id)))task.title='Check the address';
  db.matters.push({...db.matters[0],id:uid(8),client_name:'Different Person',claim_number:'Pending'},
    {...db.matters[0],id:uid(9),client_name:'North Shore',claim_number:'QA-'+('ABC'.repeat(50))},
    {...db.matters[0],id:uid(10),client_name:'North Shore',claim_number:null});
  return db;
}

async function trial(width) {
  const db=matchingFiles();
  const original=structuredClone(db);
  await run(async({page,other,calls,assert})=>{
    for(const current of [page,other]){
      await navigate(current,'Matters');
      const table=current.getByRole('table',{name:'Matters'});
      const search=current.getByLabel('Search client, claim or matter',{exact:true});
      const row=ref=>table.locator('tbody tr').filter({has:current.locator('.identity-reference').filter({hasText:ref})});
      const heading=current.locator('.file-heading');
      const fits=async()=>{
        assert(await current.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        assert(await current.locator('.identity-summary').evaluateAll(groups=>groups.length>0&&groups.every(el=>
          el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1)));
      };
      await table.waitFor();
      await fits();
      assert.equal(await table.locator('tbody tr').count(),9);
      assert.equal(await table.locator('tbody tr').filter({hasText:'Different Person'}).locator('.identity-summary').count(),0);
      assert.equal(await row('000006').count(),0);
      assert.doesNotMatch(await table.innerText(),/ARCHIVE-ONLY/);
      assert.match(await row('000004').innerText(),/Crash date unknown/);
      assert.match(await row('000004').innerText(),/Claim number unknown/);
      assert.match(await row('000007').innerText(),/Name missing/);
      assert(await row('000009').locator('.identity-summary').getByText('QA-'+('ABC'.repeat(50)),{exact:true}).isVisible());
      await search.fill('Robin Miles');
      assert.equal(await table.locator('tbody tr').count(),2);
      const first=row('000001'), second=row('000002');
      assert.match(await first.innerText(),/Shared name/);
      assert.doesNotMatch(await first.innerText(),/Shared claim|QA-0412|Feb 17/);
      assert.match(await second.innerText(),/Shared name/);
      assert.match(await second.innerText(),/Shared claim/);
      assert.doesNotMatch(await second.innerText(),/Jules Miles|QA-0401/);
      assert.equal(await first.locator('.identity-summary time').getAttribute('datetime'),'2025-02-07');
      assert.equal(await second.locator('.identity-summary time').getAttribute('datetime'),'2025-02-17');
      if(width<400)assert.match(await second.locator('summary').textContent(),/Details for Robin Miles.*QA-0412.*000002/);
      assert.equal(await table.getByRole('button',{name:/^Open matter .*Feb 7, 2025.*QA-0401.*000001/}).count(),1);
      const openSecond=table.getByRole('button',{name:/^Open task for Robin Miles.*Feb 17, 2025.*QA-0412.*000002/});
      await openSecond.click();
      await current.locator('#workspace-task-'+uid(100)+':focus').waitFor();
      await fits();
      assert.match(await heading.innerText(),/000002/);
      assert.match(await heading.innerText(),/Feb 17, 2025/);
      assert.doesNotMatch(await heading.innerText(),/Jules Miles|ARCHIVE-ONLY|QA-0401/);
      const described=await heading.locator('h2').getAttribute('aria-describedby');
      assert(described && described===await heading.locator('.identity-summary').getAttribute('id'));
      await navigate(current,'Matters');
      await search.fill('QA-0401');
      assert.equal(await table.locator('tbody tr').count(),1);
      await first.locator('.workspace-matter-link').press('Enter');
      await heading.getByText('QA-0401',{exact:true}).waitFor();
      assert.doesNotMatch(await heading.innerText(),/QA-0412|Shared claim/);
      await navigate(current,'Matters');
      await search.fill('Jules Miles');
      assert.match(await row('000003').innerText(),/Shared claim/);
      assert.doesNotMatch(await row('000003').innerText(),/Shared name|Robin Miles/);
      await search.fill('Nico Carter');
      if(await button(current,'Filters').isVisible())await button(current,'Filters').click();
      await button(current,'Show archived matters').click();
      assert.match(await row('000006').innerText(),/Archived/);
      await row('000006').locator('.workspace-matter-link').click();
      await heading.getByText('ARCHIVE-ONLY',{exact:true}).waitFor();
      assert.match(await heading.innerText(),/Archived/);
      await navigate(current,'Matters');
      await search.fill('North Shore');
      await row('000009').locator('.workspace-matter-link').click();
      await heading.locator('.identity-summary').waitFor();
      await fits();
    }
    await navigate(other,'Today');
    assert.equal(await button(other,/^File check/).count(),0);
    assert(!calls.some(c=>c.method!=='GET'));
    assert.deepEqual(db,original);
    console.log('PASS '+width+' · same names and claims, independent crashes, hidden archive, task focus, two read-only roles');
  },{db,team:true,context:{viewport:{width,height:850}}});
}

if(require.main===module)(async()=>{
  for(const width of [1440,390,320])await trial(width);
})().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={matchingFiles};
