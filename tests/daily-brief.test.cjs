const test = require('node:test');
const assert = require('node:assert/strict');
const { buildBrief, touchText } = require('../lib/daily-brief');

const day = '2026-12-26';
const client = { id: 'x', client: 'Example', stage: 'Treatment', status: 'Active' };
const log = (kind, date) => ({id:'a', type:'note', matterId:'x', summary:touchText(kind,date)});
function row(dates={}, history=[], tasks=[], matter=client) {
  return buildBrief([matter], [{matterId:'x', ...dates}], history, tasks, day, 21)[0];
}
const labels = r => r.reasons.map(reason => reason.label).join(' / ');

test('missing contact history stays unknown despite other activity',()=>{
 const r=row({}, [{type:'call',id:'old',summary:'Call',matterId:'x'}, log('attempted',day),log('reached','2027-02-03'),log('reached','2026-02-30'),{...log('reached',day),matterId:'z'}]);
 assert.equal(r.history.reached,undefined);
 assert.match(labels(r), /Verify last client/);
 assert.doesNotMatch(labels(r), /overdue/i);
});
test('14 days from a completed conversation, independent of attempts and carrier notices',()=>{
 const r=row({},[log('reached','2026-12-12'),log('attempted',day), log('reached','2026-12-01'), log('sent',day)]);
 assert.equal(r.nextContact,day);
 assert.match(labels(r),/check-in due/);
 assert.equal(row({},[log('reached','2026-12-13'),log('sent',day)]).reasons.length,0);
});
test('an intake callback remains open until reached',()=>{
 const m={...client,stage:'Intake'};
 assert.match(labels(row({}, [log('attempted',day)],[],m)),/First conversation/);
 assert.equal(row({},[log('reached',day)],[],m).reasons.length,0);
});
test('most recent prior carrier notice controls the 14-day review target',()=>{
 const m={adjusterNotice2WeekAt:'2026-12-10',adjusterNotice30DayAt:'2026-12-15',adjusterNotice60DayAt:'2027-01-15'};
 assert.doesNotMatch(labels(row(m)), /carrier/i);
 assert.match(labels(row({...m,adjusterNotice30DayAt:'2026-12-12'})),/carrier/i);
});
test('records and bills tracked independently, no automatic demand',()=>{
 assert.match(labels(row({medicalRecordsComplete:true})),/missing bills/);
 assert.match(labels(row({medicalBillsComplete:true})),/missing records/);
 assert.match(labels(row({medicalRecordsComplete:true,medicalBillsComplete:true})),/consider demand timing/);
 assert.match(labels(row({demandSentAt:'2026-12-01'})),/verify carrier response/);
});
test('dated tasks and logged contact remain independent',()=>{
 const task={matterId:'x',title:'Return client call',status:'open',owner:'Garrick',due:day};
 const a=row({},[log('reached',day),log('sent',day)],[task,{...task,status:'done'},{...task,owner:'Doug'},{...task,matterId:'y'}]);
 assert.equal(a.reasons.length,1);assert.equal(a.reasons[0].lane,'promises');
});
test('offer review independent of owner or projected value, no assumed expiry',()=>{
 const a=row({firstOfferAt:day},[],[],{...client,owner:'Other',value:'$0'});
 assert.match(a.reasons[0].label,/First offer recorded/);
 assert.doesNotMatch(labels(row({firstOfferAt:day,settlementReachedAt:day})),/offer/i);
 assert.match(labels(row({settlementCheckReceivedAt:day})),/confirm client payment/);
});
test('no archived or closed items, one row per matter, no 8 item cap',()=>{
 const m=Array.from({length:15},(_,i)=>({...client,id:String(i)}));
 assert.equal(buildBrief([...m,{...client,archived:true},{...client,status:'Closed'}],[],[],[],day,21).length,15);
});
test('a dated commitment today takes precedence over an old unresolved offer',()=>{
 const task={matterId:'x',title:'Call today',status:'open',owner:'Garrick',due:day};
 const r=row({firstOfferAt:'2026-12-01'},[],[task]);
 assert.equal(r.reasons[0].label,'Call today');
 assert.match(labels(r),/First offer recorded/);
});

test('an unanswered attempt resurfaces even before the normal check-in date',()=>{
 const {clientCallList}=require('../lib/daily-brief');
 const past=log('reached','2026-12-20');
 const attempt=log('attempted','2026-12-24');
 const calls=[row({},[past,attempt]),row({},[past]),row({},[attempt,log('reached','2026-12-24')]),row({clientCheckSentAt:day},[past,attempt])];
 assert.deepEqual(clientCallList(calls,'retry',day),[calls[0]]);
 assert.equal(calls[0].nextContact,'2027-01-03');
 assert.match(labels(calls[0]),/Attempt logged/);
 assert.deepEqual(clientCallList(calls,'now',day),[calls[0]]);
});
test('plan seven days ahead without moving the two-week cadence or hiding an attempt',()=>{
 const {clientCallList,nextWeekdayAfter}=require('../lib/daily-brief');
 const days=['12','19','20','13','14'];
 const rows=days.map(t=>row({},[log('reached','2026-12-'+t)]));
 assert.deepEqual(clientCallList(rows,'week',day).map(r=>r.nextContact),['2026-12-27','2026-12-28','2027-01-02']);
 assert.equal(nextWeekdayAfter('2026-12-25'),'2026-12-28');
 assert.equal(nextWeekdayAfter(day),'2026-12-28');
 assert.equal(nextWeekdayAfter('2026-12-31'),'2027-01-01');
});
