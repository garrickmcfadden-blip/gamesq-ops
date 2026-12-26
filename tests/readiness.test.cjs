const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readiness } = require('../lib/readiness');
const { touchText } = require('../lib/daily-brief');
const { defaultThresholds } = require('../lib/settings');
const today = '2026-12-26';
const client = { id:'x', stage:'Treatment', status:'Active', client:'Sample' };
function groups(milestone={},matter={},other={}) {
  return readiness({matters:[{...client,...matter}],milestones:[{matterId:'x',...milestone}],
    waitingOn:[],activity:[],thresholds:defaultThresholds,...other},today);
}
test('settlement and disbursement steps take precedence over intake and treatment',()=>{
  const d={retainerSentAt:today,settlementReachedAt:'2026-11-16',settlementCheckReceivedAt:'2026-12-22T00:00:00Z'};
  const g=groups(d);
  assert.equal(g.payment[0].since,'2026-12-22');
  assert.equal(g.proof.length+g.intake.length+g.carrier.length,0);
  assert.equal(groups({...d,clientCheckSentAt:today}).payment.length,0);
  assert.equal(groups({...d,clientCheckSentAt:'2026-12-27'}).payment.length,1);
  assert.match(groups({},{stage:'Resolution'}).payment[0].evidence,/stage only/);
});
test('explicit waiting items use their actual wording and do not invent requests',()=>{
  const waitingOn = ['Preserve camera footage','Obtain delivery log'].map(subject=>({subject,matterId:'x',waitingOn:'Shop',next:'Check response'}));
  waitingOn.push({matterId:'other',subject:'Exclude'});
  const g=groups({}, {}, {waitingOn});
  assert.equal(g.waiting.length,1);
  assert.match(g.waiting[0].evidence,/camera footage/);
  assert.match(g.waiting[0].gaps[0],/delivery log/);
  assert.equal(groups().waiting.length,0);
  assert.equal(groups({}, {archived:true}, {waitingOn}).waiting.length,0);
  assert.equal(groups({}, {status:'Closed'}, {waitingOn}).waiting.length,0);
});
test('missing order history, recorded receipt and separate completeness flags are distinct',()=>{
  assert.match(groups().proof[0].evidence,/No dated/);
  assert.match(groups({recordsFirstOrderedAt:today}).proof[0].evidence,/ordered/);
  const r=groups({recordsReceivedAt:today,medicalRecordsComplete:true}).proof[0];
  assert.match(r.action,/Verify bills/);
  assert.match(r.evidence,/Receipt/);
  assert.match(groups({medicalBillsComplete:true}).proof[0].action,/Verify records/);
  const g=groups({medicalRecordsComplete:true,medicalBillsComplete:true});
  assert.equal(g.proof.length,0);
  assert.match(g.demand[0].action,/decide/);
});
test('carrier and demand follow-ups honor dated evidence and the configured interval',()=>{
  const activity=[{matterId:'x',id:'1',type:'note',summary:touchText('sent','2026-12-13')}];
  assert.equal(groups({letterOfRepSentAt:'2026-11-11'}, {}, {activity}).carrier.length,0);
  assert.equal(groups({adjusterNotice30DayAt:'2026-12-12'}).carrier[0].since,'2026-12-12');
  const d={demandSentAt:'2026-12-10'};
  assert.equal(groups(d).demand.length,0);
  const thresholds={...defaultThresholds,demandWithoutOfferDays:16};
  const g=groups(d,{},{thresholds});
  assert.equal(g.demand.length,1);
  assert.equal(g.carrier.length+g.proof.length,0);
  assert.equal(groups({...d,firstOfferAt:today},{},{thresholds}).demand.length,0);
});
test('intake distinguishes an attempt, a completed conversation and an unsigned retainer',()=>{
  const first={stage:'Intake'};
  const activity=[{matterId:'x',id:'3',type:'note',summary:touchText('attempted',today)}];
  assert.match(groups({},first,{activity}).intake[0].evidence,/attempted/);
  activity.push({matterId:'x',id:'4',type:'note',summary:touchText('reached',today)});
  assert.match(groups({},first,{activity}).intake[0].evidence,/Conversation/);
  assert.match(groups({retainerSentAt:'2026-12-11'},first,{activity}).intake[0].action,/signature/);
  assert.equal(groups({retainerSignedAt:today},first).intake.length,0);
});
