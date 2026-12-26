const test=require('node:test');
const assert=require('node:assert/strict');
const {listAgenda,calendarReminder}=require('../lib/agenda');
const day='2027-01-01';
test('agenda distinguishes internal targets, exact dates and completed work',()=>{
 const sample=listAgenda([{id:'1',client:'Example',statute:day},{id:'2',archived:true,statute:day}],[{matterId:'1',defendantAnswerReceivedAt:day,firstDiscoverySentAt:day,trialDate:day}], [{id:'3',matterId:'1',status:'done',due:day}], [{id:'f',title:'Desk',startsAt:day}],day);
 assert.deepEqual(sample.map(e=>e.kind).sort(),['Event','Recorded','Recorded','Target','Target']);
 assert.throws(()=>calendarReminder(sample.find(e=>e.kind==='Target'),'uid'));
});
test('calendar download omits matter data and keeps event time and calendar date intact',()=>{
 const e={day,client:'Jane Doe',matter:'private',label:'sensitive',kind:'Task'};
 const s=calendarReminder(e,'uid');
 assert.doesNotMatch(s,/Jane|private|sensitive/);assert.match(s,/DTSTART;VALUE=DATE:20270101/);
 assert.match(calendarReminder({...e,time:'2027-01-01T09:00:00-07:00'},'uid'),/DTSTART:20270101T160000Z/);
});
