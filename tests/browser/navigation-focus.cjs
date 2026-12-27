'use strict';
const {run}=require('./smoke.cjs');
const {matchingFiles}=require('./identity-surfaces.cjs');
const button=(root,name)=>root.getByRole('button',{name,exact:true});
async function check(width){
  await run(async({page,other,assert,calls})=>{
    for(const p of [page,other]){
      const matters=button(p.locator('.workspace-navigation'),'Matters');
      const heading=p.locator('.file-heading');
      const search=p.getByLabel('Search client, claim or matter',{exact:true});
      await matters.focus();
      await matters.evaluate(el=>{
        // Hold only frames scheduled by this navigation, with later real input left intact.
        const queued=[], frame=window.requestAnimationFrame;
        window.requestAnimationFrame=cb=>queued.push(cb);
        try{ el.click(); }finally{window.requestAnimationFrame=frame;}
        window.releaseNavigation=()=>{for(const cb of queued)cb(performance.now());return queued.length;};
      });
      await search.fill('QA-0401');
      const file=p.locator('.workspace-matter-link').filter({hasText:'QA-0401'});
      await file.focus();
      const state=await file.evaluate(el=>{
        const before=document.activeElement===el;
        const count=window.releaseNavigation();
        return {before,count,current:document.activeElement.tagName,after:document.activeElement===el};
      });
      console.log('Deferred navigation test',width,state);
      assert(state.count>0 && state.before && state.after,'A delayed page title stole focus from the chosen file');
      await p.keyboard.press('Enter');
      await heading.getByText('QA-0401',{exact:true}).waitFor();
      await button(p.locator('.workspace-navigation'),'Today').click();
      await p.locator('h1:focus').filter({hasText:'Today'}).waitFor({timeout:1200});
    }
    assert(!calls.some(c=>c.method!=='GET'));
  },{db:matchingFiles(),team:true,context:{viewport:{width,height:800}}});
}
(async()=>{for(const width of [390,1440,320])await check(width)})()
  .catch(e=>{console.error(e);process.exitCode=1;});
