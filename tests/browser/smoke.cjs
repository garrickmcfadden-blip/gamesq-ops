// Offline-only browser rehearsal. All records and session tokens are invented.
// The sole continuing request origin is the local Next build. No backend is contacted.
const { chromium } = require('playwright');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const app = 'http://127.0.0.1:49490', backend='http://127.0.0.1:49491';
const uid = i => '115e4882-3426-4e21-bc60-'+String(i).padStart(12,'0');
const date = (n=0) => new Date(Date.parse(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Phoenix'}).format(new Date())+'T12:00:00Z') + n*86400000).toISOString().slice(0,10);
const stamp = (n,h='12') => date(n)+'T'+h+':00:00-07:00';
function fixture(){
 const matters=[
 ['Avery Lane','Intake','Return first call',-1],
 ['Robin Fields','Treatment','Discuss return to work',-30],
 ['Sam Vale','Demand','Discuss written terms',-68],
 ['Kai Hart','Litigation','Prepare for discovery',-86],
 ['Terry Blue','Resolution','File closed',-130],
 ['Parker Green','Resolution','Archived',-120],
 ['Jules West','Treatment','Reconcile provider bills',-47],
 ].map(([name,stage,next,offset],index)=>({
  id:uid(index+1),client_name:name,title:name+' · Sample '+(index+1),stage,status:index===4||index===5?'Closed':'Active',
  owner:'Garrick',priority:index===3?'critical':index===2?'high':'medium',incident_date:date(offset-7),
  statute_date:index===3?date(6):null,created_at:stamp(offset),archived:index===5,
  last_activity:'Practice record',next_action:next,projected_value:null,source_type:'Community',campaign:'Good People Hire Lawyers'
 }));
 const tasks=[
 [2,'Client check-in',-1,'open'],[1,'Return first call',0,'open'],[4,'Prepare discovery responses',3,'in_progress'],
 [2,'Confirm preferred contact method',null,'open'],[6,'Archived task sentinel',-5,'open'],
 [3,'Completed task sentinel',-10,'done'],[5,'Closed task sentinel',-2,'open'],
 ].map(([n,title,day,status],i)=>({id:uid(100+i),matter_id:uid(n),title,status,priority:n===4?'critical':'medium',owner:'Garrick',due_at:day===null?null:stamp(day,'15'),created_at:stamp(-15)}));
 return {matters,tasks,
  matter_milestones:[
   {matter_id:uid(1),lead_created_at:date(-1)},
   {matter_id:uid(2),retainer_signed_at:date(-27),letter_of_rep_sent_at:date(-25),records_first_ordered_at:date(-21)},
   {matter_id:uid(3),retainer_signed_at:date(-61),medical_records_complete:true,medical_bills_complete:true,demand_sent_at:date(-22),first_offer_at:date(-1)},
   {matter_id:uid(4),complaint_filed_at:date(-50),discovery_responses_due_at:date(2),trial_date:date(116)},
   {matter_id:uid(5),settlement_reached_at:date(-40),client_check_sent_at:date(-29)},
   {matter_id:uid(6),first_offer_at:date(-26)},
   {matter_id:uid(7),retainer_signed_at:date(-45),records_first_ordered_at:date(-27),medical_records_complete:true,medical_bills_complete:false}
  ],
  contacts:matters.map((m,i)=>({id:uid(200+i),matter_id:m.id,name:m.client_name,role:'client',phone:'602-555-010'+i,email:'sample'+i+'@example.invalid'})),
  waiting_items:[{id:uid(300),matter_id:uid(7),subject:'Itemized statement',waiting_on:'Practice clinic',age_label:'8 days',next_step:'Confirm receipt'}],
  events:[{id:uid(400),matter_id:uid(4),kind:'deadline',title:'Check calendar',starts_at:stamp(0,'14')}],
  matter_notes:[],app_settings:[],money_items:[],
  activity_log:[{id:uid(500),matter_id:uid(2),activity_type:'call',summary:'Call to the carrier',created_at:stamp(-2)}]
 };
}
async function run(test,options={}){
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,headless:true,args:['--disable-background-networking','--disable-sync','--disable-default-apps','--disable-extensions','--disable-component-update','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 try{

  const db=options.db||fixture(),calls=[],errors=[],blocked=[];
  const clock={now:options.now};
  const start=async(role)=>{
  const ctx=await browser.newContext({serviceWorkers:'block',timezoneId:'America/Phoenix',viewport:{width:1440,height:1024},...options.context});
  const page=await ctx.newPage();
  if(clock.now) await page.clock.setFixedTime(new Date(clock.now));
  if(options.setup) await options.setup({page,ctx,role});
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  const user={id:uid(role==='doug'?902:901),email:role+'@gamesqlaw.com',role:'authenticated',aud:'authenticated',app_metadata:{},user_metadata:{}};
  if(role!=='anonymous')await page.addInitScript(({app,user,ttl})=>{
    if(location.origin!==app||sessionStorage.getItem('mc-qa-init'))return;
    sessionStorage.setItem('mc-qa-init','1');
    localStorage.setItem('sb-127-auth-token',JSON.stringify({user,access_token:'fictional-local-only',refresh_token:'fictional-local-only',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+ttl,expires_in:ttl}));
  },{app,user,ttl:options.now?60*86400:3600});
  await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method();
    if(u.origin===app && ['GET','HEAD'].includes(method))return route.continue();
    if(u.origin!==backend){blocked.push(method+' '+u.origin);return route.abort()}
    const headers={'access-control-allow-origin':app,'access-control-allow-headers':req.headers()['access-control-request-headers']||'*','access-control-allow-methods':'GET,HEAD,POST,PATCH,DELETE,OPTIONS','access-control-expose-headers':'Content-Range','content-type':'application/json'};
    const reply=(data,status=200)=>route.fulfill({status,headers,body:status===204?'':JSON.stringify(data)});
    if(method==='OPTIONS')return reply(null,204);
    if(u.pathname==='/auth/v1/user')return reply(user);
    if(u.pathname==='/auth/v1/logout')return reply(null,204);
    const table=u.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1];
    if(!table||!Object.hasOwn(db,table)){blocked.push(method+' '+u.pathname);return reply({message:'unmapped fixture'},404)}
    const payload=req.postData()?req.postDataJSON():null;
    const call={method,table,payload,query:u.search};
    calls.push(call);
    if(options.intercept && await options.intercept({call,db,reply,route}))return;
    const filters=[...u.searchParams].filter(([k])=>!['order','select','limit','offset','columns','on_conflict'].includes(k));
    const matches=row=>filters.every(([k,v])=>v==='is.null'?row[k]==null:v.startsWith('eq.')?String(row[k])===v.slice(3):v.startsWith('in.(')&&v.slice(4,-1).split(',').includes(String(row[k])));
    let rows=db[table].filter(matches);
    if (method==='GET' && req.headers().prefer?.includes('count=exact')) {
      const total=rows.length, start=Number(u.searchParams.get('offset')||0);
      const size=Math.min(Number(u.searchParams.get('limit')||1000),options.pageSize||1000);
      rows=rows.slice(start,start+size);
      headers['content-range']=(rows.length?start+'-'+(start+rows.length-1):'*')+'/'+total;
    }
    if(method==='POST' && !u.searchParams.get('on_conflict') && [].concat(payload).some(row=>row.id && db[table].some(r=>r.id===row.id))) {
      return reply({code:'23505',message:'duplicate synthetic primary key'},409);
    }
    if(method==='POST'){
      rows=[].concat(payload).map(rec=>{
       const key=u.searchParams.get('on_conflict');
       const old=key && db[table].find(r=>r[key]===rec[key]);
       if(old)return Object.assign(old,rec);
       const next={id:randomUUID(),created_at:clock.now||new Date().toISOString(),
         ...(table==='matters'?{archived:false}:{}),...rec};
       db[table].unshift(next);return next;
      });
    }else if(method==='PATCH'){rows.forEach(r=>Object.assign(r,payload))}
    else if(method==='DELETE'){db[table]=db[table].filter(row=>!matches(row))}
    else if(method!=='GET'){blocked.push(method+' '+table);return reply({},405)}
    return reply(req.headers().accept?.includes('vnd.pgrst.object')?rows[0]:rows,method==='POST'?201:200);
  });
  await page.goto(app,{waitUntil:'networkidle'});
  return {page,ctx};
  };
  const role=options.role||'garrick';
  const [primary,second]=await Promise.all([start(role),options.team?start(role==='doug'?'garrick':'doug'):undefined]);
  const advance=async instant=>{
    clock.now=new Date(instant).toISOString();
    for(const session of [primary,second]) if(session) {
      await session.page.clock.setFixedTime(new Date(instant));
      await session.page.evaluate(()=>{
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('visibilitychange'));
      });
    }
  };
  const api={...primary,db,calls,errors,blocked,assert,uid,date,stamp,app,backend,other:second?.page,advance};
  await test(api);
  assert.deepEqual(blocked,[],'Unmapped requests blocked');assert.deepEqual(errors,[],'Page exceptions');
  console.log('PASS synthetic browser checks ('+calls.length+' intercepted DB requests)');
 }finally{await browser.close()}
}
module.exports={run,fixture,uid,date,stamp};
