'use strict';
// Scripted, offline correctness runs. Durations include diagnostic checks and have no operator score.
process.env.TZ='America/Phoenix';
const fs=require('node:fs/promises');
const path=require('node:path');
const {run}=require('./smoke.cjs');
const {makeScenario,SEEDS}=require('../scenarios/seeds.cjs');
const sizes={ desktop:{width:1440,height:900}, phone:{width:390,height:844} };
const out=process.env.MC_EVIDENCE;
const allJobs=Object.keys(makeScenario('A').jobs);

async function trial(seed,device,key) {
  const scenario=makeScenario(seed);
  const role=key==='handoff'?'doug':'garrick';
  const id=[seed,device,key].join('-');
  const dir=out&&path.resolve(out,id);
  if(dir) await fs.mkdir(dir,{recursive:true});
  const counters={clicks:0,keys:0,inputs:0};
  const observations=[];
  const receipts=[];
  let elapsed;
  await run(async api=>{
    const {page,other,assert}=api;
    await Promise.all([page,other].map(p=>p.locator('.workspace-navigation').waitFor()));
    const capture=async (label,p=page)=>{
      if(!/^[a-z0-9_-]+$/i.test(label))throw Error('Invalid capture label');
      const layout=await p.evaluate(()=>({viewport:innerWidth,width:document.documentElement.scrollWidth}));
      observations.push({label,...layout});
      if(dir)await p.screenshot({path:path.join(dir,label+'.png'),animations:'disabled'});
      assert(layout.width<=layout.viewport+1,'Unexpected horizontal overflow at '+label);
    };
    const job=scenario.jobs[key];
    const perform=require('./jobs/'+key+'.cjs');
    const start=performance.now();
    try{
      await capture('start');
      await perform({...api,scenario,job,capture,receipts});
      await capture('finish');
    }catch(error){
      if(dir) await page.screenshot({path:path.join(dir,'failure.png'),animations:'disabled'}).catch(()=>{});
      throw error;
    }finally{
      elapsed=Math.round(performance.now()-start);
      if(dir) await fs.writeFile(path.join(dir,'observations.json'),JSON.stringify({
        id,role,elapsedMs:elapsed,counters,observations,receipts,requests:api.calls.map(({method,table})=>({method,table})),
        errors:api.errors,blocked:api.blocked
      },null,2));
    }
  },{
    db:scenario.db,role,now:scenario.now,team:true,context:{viewport:sizes[device],timezoneId:scenario.timezoneId},
    setup:async({page,role:viewer})=>{
      if(key==='deadline'){
        await page.exposeFunction('testDelivery',message=>receipts.push({...message,viewer}));
        await page.addInitScript(()=>{
          class NotificationDouble {
            static permission='default';
            static async requestPermission(){return this.permission='granted';}
            constructor(title,options) {
              this.closed=false;
              setTimeout(async()=>{
                if(this.closed)return;
                await window.testDelivery({title,options,at:new Date().toISOString()});
                if(!this.closed)this.onshow?.(new Event('show'));
              },0);
            }
            close(){this.closed=true;}
          }
          Object.defineProperty(window,'Notification',{value:NotificationDouble,configurable:true});
        });
      }
      if(viewer===role){
        await page.exposeFunction('measureAction',key=>{counters[key]++;});
        await page.addInitScript(()=>{
          for(const [event,key] of [['click','clicks'],['keydown','keys'],['input','inputs']]){
            document.addEventListener(event,()=>void window.measureAction(key),true);
          }
        });
      }
    }
  });
  console.log('PASS',id,elapsed+'ms',JSON.stringify(counters));
}

(async()=>{
  const requested=process.argv.slice(2);
  const keys=requested.length?requested:allJobs;
  if(keys.some(k=>!allJobs.includes(k))) throw Error('Unknown workflow');
  const failures=[];
  let count=0;
  for(const seed of SEEDS)for(const device of Object.keys(sizes))for(const key of keys){
    count++;
    try{await trial(seed,device,key);}
    catch(error){failures.push([seed,device,key]);console.error('FAIL',seed,device,key,error);}
  }
  console.log('Workflow results',count-failures.length+'/'+count,JSON.stringify(failures));
  if(failures.length) process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
