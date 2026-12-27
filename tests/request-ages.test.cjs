'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readRequestDate, setRequestDate, requestDays, requestAgeLabel, waitingAges } = require('../lib/request-age');
const { recordsAging, requestGroups, requestTaskTitle, requestTaskMatches } = require('../lib/records-aging');
const { makeScenario, toWorkspace } = require('./scenarios/seeds.cjs');

test('only an explicit request date sets age, including at DST and month boundaries',()=>{
  for (const label of [undefined,42,{malformed:true},'','57 days','Est. Sep 20, 2027','5/2/27','2027-05-02','$1,230',
    'Invoice 782052','Requested · 2027-02-29','Requested · 2027-01-01 revised',
    'Requested · 2027-01-01T00:00:00Z','Notes\nRequested · 2027-01-01','Requested · 0000-06-01']) {
    assert.equal(requestDays(label,'2027-05-07'),undefined);
    assert.match(requestAgeLabel(label,'2027-05-07'),/^Request date unknown/);
  }
  const label=setRequestDate('','2026-03-07');
  assert.equal(requestDays(label,'2026-03-06'),undefined);
  assert.equal(requestDays(label,'2026-03-09'),2);
  assert.equal(requestDays(label,'2026-03-09T12:00:00Z'),undefined);
  assert.equal(requestDays(setRequestDate('','2028-02-29'),'2028-03-01'),1);
  assert.match(requestAgeLabel(label,'2026-03-06'),/^Check request date/);
  assert.match(requestAgeLabel(label,'2026-03-07'),/Today/);
  assert.match(requestAgeLabel(label,'2026-03-08'),/1 day$/);
  assert.throws(()=>setRequestDate('old','2027-02-29'),/date/);
});

test('a prior note survives separate edits, corrected dates, and clearing only the new date',()=>{
  const prior=' 35 days · verify \nCheck fax date before action. ';
  const added=setRequestDate(prior,'2027-05-01');
  assert.deepEqual(readRequestDate(added),{day:'2027-05-01',previous:prior});
  assert.equal(setRequestDate(added,'2027-05-01'),added);
  const changed=setRequestDate(added,'2027-05-05');
  assert.equal(readRequestDate(changed).previous,prior);
  assert.equal(requestDays(changed,'2027-05-07'),2);
  assert.equal(setRequestDate(changed,''),prior);
  assert.match(requestAgeLabel(prior,'2027-05-07'),/Recorded label/);
  assert.doesNotMatch(requestAgeLabel(changed,'2027-05-07'),/35 days/);
});

test('seven days is inclusive for recent requests, and old labels never inflate the overdue queue',()=>{
  const {date,today}=makeScenario();
  const items=[-7,-8,-40,-1,0,2].map(n=>({id:'day'+n,age:setRequestDate('',date(n))}));
  items.push({id:'legacy',age:'9 days'},{id:'unknown',age:''});
  const {over,unknown}=waitingAges(items,today);
  assert.deepEqual(over.map(item=>item.id),['day-40','day-8']);
  assert.deepEqual(unknown.map(item=>item.id),['day2','legacy','unknown']);
  assert.equal(waitingAges(items,date(1)).over.length,3);
});

test('two requests to one provider have their own days, even with a completed file or different first order',()=>{
  const {db,uid,date,today}=makeScenario('A');
  const data=toWorkspace(db);
  const base=data.waitingOn.find(w=>w.matterId===uid(3));
  const milestone=data.milestones.find(m=>m.matterId===uid(3));
  milestone.recordsFirstOrderedAt=date(-40);
  data.waitingOn.push({...base,id:uid(750),age:setRequestDate('',date(-2)),subject:'Discharge summary'},
    {...base,id:uid(751),age:setRequestDate('',date(-21)),subject:'Invoice'},
    {...base,id:uid(752),age:setRequestDate('',date(-28)),subject:'Imaging report'},
    {...base,id:uid(753),age:setRequestDate('',date(3)),subject:'Future request'});
  const initial=structuredClone(data);
  const report=recordsAging(data,today);
  assert.equal(report.over.find(m=>m.matterId===uid(3)).days,40);
  const matched=requestGroups(report.requests,21,'Copper Morgan');
  assert.equal(matched.all.length,5);
  assert.deepEqual(matched.over.map(r=>r.days),[28]);
  assert.deepEqual(matched.within.map(r=>r.days),[21,2]);
  assert.deepEqual(matched.unknown.map(r=>r.id).sort(),[base.id,uid(753)].sort());
  assert.equal(requestGroups(report.requests,21,'4403 discharge').all[0].days,2);
  assert.equal(requestGroups(report.requests,21,'morgan Doug').all.length,5);
  assert.deepEqual(initial,data);
  milestone.medicalRecordsComplete=milestone.medicalBillsComplete=true;
  assert.equal(recordsAging(data,today).requests.filter(r=>r.matterId===uid(3)).length,5);
  assert(!recordsAging(data,today,21,'Garrick').requests.some(r=>r.matterId===uid(3)));
});

test('only exact provider names on the same open file count, preserving other recipients for review',()=>{
  const {db,uid,date,today}=makeScenario('A');
  const data=toWorkspace(db);
  const base=data.waitingOn.find(w=>w.matterId===uid(3));
  const item=(n,owner,recipient)=>({...base,id:uid(n),matterId:uid(owner),age:setRequestDate('',date(-81)),waitingOn:recipient});
  data.waitingOn.push(item(760,3,' COPPER    TRAIL clinic '),item(761,3,'Copper'),
    item(762,4,'Copper Trail Clinic'),item(763,13,'Copper Trail Clinic'),item(764,14,'Copper Trail Clinic'),
    item(765,3,'Adjuster History'),item(766,3,''));
  data.contacts.push({matterId:uid(3),name:'Adjuster History',role:'adjuster'});
  const report=recordsAging(data,today);
  assert.deepEqual(report.requests.filter(r=>r.days===81).map(r=>r.id),[uid(760)]);
  assert.deepEqual(report.unmatched.map(r=>r.id).sort(),[761,762,765,766].map(uid));
  assert.equal(requestGroups(report.requests,21,'Copper').all.length,2);
});

test('only same-file open tasks with the exact generated title can stand in for Add dated task',()=>{
  const request={id:'req1',matterId:'file1',provider:'East Clinic',subject:'Visit notes'};
  const title=requestTaskTitle(request);
  assert.equal(title,'Follow up with East Clinic about Visit notes');
  const base={matterId:request.matterId,title,status:'open',owner:'Doug',due:'2027-05-07'};
  const tasks=[{}, {status:'waiting'}, {status:'in_progress',due:'No due date'}, {matterId:'file2'},
    {status:'done'}, {status:'pending'}, {title:title.toUpperCase()}, {title:title+' '},
    {title:'Follow up with East Clinic'}, {title:title+' copy'}, {id:''},
  ].map((entry,id)=>({...base,id:'task'+id,...entry}));
  const requests=[request, {...request,id:'req2',matterId:'file2'},
    {...request,id:'req3',subject:'Itemized Bill'}, {...request,id:'req4',matterId:'file3'}];
  const before=structuredClone({tasks,requests});
  const matches=requestTaskMatches(requests,tasks);
  assert.deepEqual(matches.get('req1').map(t=>t.id),['task0','task1','task2']);
  assert.deepEqual(matches.get('req2').map(t=>t.id),['task3']);
  assert.equal(matches.has('req3'),false);
  assert.equal(matches.has('req4'),false);
  assert.deepEqual({tasks,requests},before);
});
