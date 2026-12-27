const {test}=require('node:test');
const assert=require('node:assert/strict');
const {makeScenario,toWorkspace}=require('./scenarios/seeds.cjs');
const {buildBrief}=require('../lib/daily-brief.ts');
const {checkFiles,checkMatches}=require('../lib/file-check.ts');

function setup() {
  const {uid,db,today,date}=makeScenario('A');
  const data=toWorkspace(db);
  const rows=()=>checkFiles(buildBrief(data.matters,data.milestones,data.activity,data.tasks,today,30),data.tasks,data.milestones,today);
  return {data,uid,date,rows,read:n=>rows().find(f=>f.row.matter.id===uid(n))};
}
test('Open file check excludes closed and archived cases, ignores done tasks, and includes both team members',()=>{
  const {rows,read}=setup();
  assert.equal(rows().length,12);
  assert.equal(read(13),undefined);
  assert.equal(read(14),undefined);
  assert.equal(read(8).steps.length,0);
  assert(read(8).row.matter.nextAction && read(8).flags.plan);
  assert.equal(read(5).steps[0].task.owner,'Doug');
  assert.equal(read(5).flags.plan,false);
  assert.equal(read(2).steps[0].missing,'date');
  assert(checkMatches(read(2),'alternate Doug 4402'));
  assert(!checkMatches(read(2),'Taylor'));
  assert.equal(read(10).time,'2027-05-20');
  assert.equal(rows()[0].row.matter.client,'Quinn Fox');
});
test('Unrelated owner and date cannot be combined. Undated steps stay visible next to fully assigned work',()=>{
  const {data,uid,read}=setup();
  const task=data.tasks.find(t=>t.matterId===uid(1));
  data.tasks.push({...task,id:uid(900),owner:'Doug',due:'No due date'});
  task.owner='';
  assert.equal(read(1).steps.length,2);
  assert.equal(read(1).flags.plan,true);
  assert.deepEqual(read(1).steps.map(s=>s.missing),['date','owner']);
  task.owner='Garrick';
  assert(read(1).flags.plan);
  data.tasks.at(-1).due=task.due;
  assert.equal(read(1).flags.plan,false);
  task.due='2027-02-29';
  assert(read(1).flags.plan);
});
test('Only saved, explicit conversations count. A later attempt remains separate',()=>{
  const {data,uid,read,date}=setup();
  assert.equal(read(8).row.history.reached,date(-4));
  assert.equal(read(8).row.unansweredSince,date(-3));
  assert.equal(read(8).flags.contact,true);
  const entry={type:'note',matterId:uid(3),summary:'Client conversation completed · '+date(-1)};
  data.activity.push({...entry,id:'activity-temp'},{...entry,id:'future',summary:'Client conversation completed · '+date(1)});
  assert.equal(read(3).row.history.reached,undefined);
  data.activity.push({...entry,id:'confirmed'});
  assert.equal(read(3).flags.contact,false);
  assert.equal(read(3).row.nextContact,date(13));
});
test('Stage mismatches are prompts. Never infer a date or rewrite an existing stage',()=>{
  const {data,uid,read,date,rows}=setup();
  const m=data.milestones.find(m=>m.matterId===uid(3));
  m.complaintFiledAt=date(-2);
  const matter=data.matters.find(m=>m.id===uid(3));
  assert.equal(read(3).signal,'Complaint recorded');
  assert.equal(matter.stage,'Treatment');
  assert.equal(read(3).dates[0].day,undefined);
  matter.statute=date(15);
  assert.equal(read(3).flags.dates,false);
  m.discoveryResponsesDueAt=date(14);
  assert.equal(read(3).flags.dates,true);
  m.discoveryResponsesDueAt=date(-1);
  assert.equal(rows()[0].row.matter.id,uid(3));
  m.discoveryResponsesDueAt='2027-02-29';
  assert.equal(read(3).flags.dates,true);
});
