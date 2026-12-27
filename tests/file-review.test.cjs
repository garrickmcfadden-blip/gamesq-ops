const {test}=require('node:test');
const assert=require('node:assert/strict');
const {makeScenario,toWorkspace}=require('./scenarios/seeds.cjs');
const {buildBrief}=require('../lib/daily-brief.ts');
const {checkFiles,completionSource}=require('../lib/file-check.ts');
const {advanceReview,checkProgress,startReview,reviewEntries,reviewFacts,changedAreas}=require('../lib/file-review.ts');

function setup() {
  const {db,uid,date,today}=makeScenario();
  const data=toWorkspace(db);
  data.activity.push({id:uid(911),type:'note',matterId:uid(10),summary:'Client conversation completed · '+date(-2)});
  const rows=()=>checkFiles(buildBrief(data.matters,data.milestones,data.activity,data.tasks,today,30),data.tasks,data.milestones,today);
  const find=n=>rows().find(f=>f.row.matter.id===uid(n));
  return {db,uid,date,today,data,rows,find};
}

test('Stage, a completed conversation, and an assigned dated task must each have evidence',()=>{
  const {find}=setup();
  assert.deepEqual(checkProgress(find(1)).missing,['last conversation']);
  assert.deepEqual(checkProgress(find(2)).missing,['last conversation','task details']);
  assert.deepEqual(checkProgress(find(8)).missing,['next task']);
  assert.deepEqual(checkProgress(find(10)).missing,[]);
  assert(checkProgress(find(10)).facts);
});

test('No mark from an incomplete, duplicate, malformed, foreign or unzoned task',()=>{
  const {find,uid}=setup();
  const file=find(10);
  const task=file.steps[0].task;
  const original=task.due;
  file.steps.push(file.steps[0]);
  assert(!checkProgress(file).facts);
  file.steps.pop();
  task.due='2027-05-13T09:00:00';
  assert(!checkProgress(file).facts);
  task.due=original;
  task.matterId=uid(3);
  assert(!checkProgress(file).facts);
});

test('Original IDs retain order despite re-sorting, inserts, deferrals and disappearance',()=>{
  const {uid,find}=setup();
  const selected=[find(10),find(3),find(1)];
  const session=startReview(selected,'Selected');
  const updated=[find(3),find(10),find(11)];
  const next=advanceReview(session,updated,checkProgress(selected[0]).facts);
  assert.deepEqual(next.ids,[uid(10),uid(3),uid(1)]);
  assert.equal(next.current,uid(3));
  const last=advanceReview(next,updated);
  assert.equal(last.current,undefined);
  assert.deepEqual(reviewEntries(last,updated).map(e=>e.state),['reviewed','deferred','unavailable']);
  assert.equal(session.reviewed.size,0);
  assert.equal(next.deferred.size,0);
  assert.equal(reviewEntries(last,selected)[2].state,'remaining');
});

test('A changed date, status, contact or task cannot inherit an earlier verification',()=>{
  const {find,date}=setup();
  const files=[find(10)];
  const first=startReview(files,'Selected');
  const facts=checkProgress(files[0]).facts;
  const checked=advanceReview(first,files,facts);
  assert.equal(reviewEntries(checked,files)[0].state,'reviewed');
  for(const [edit,name] of [
    [file=>file.row.matter.status='Case open','File identity or status'],
    [file=>file.row.matter.stage='Treatment','Stage or milestones'],
    [file=>file.row.history.reached=date(-1),'Client contact'],
    [file=>file.steps[0].task.owner='Doug','Tasks or next step'],
    [file=>file.milestone.discoveryResponsesDueAt=date(5),'Recorded dates'],
  ]){
    const next=structuredClone(files[0]);
    edit(next);
    assert.deepEqual(changedAreas(facts,checkProgress(next).facts),[name]);
    assert.equal(advanceReview(first,[next],facts),first);
    assert.equal(reviewEntries(checked,[next])[0].state,'changed');
  }
});

test('Equivalent timestamp offsets and task order compare equal but microsecond changes do not',()=>{
  const {find,uid}=setup();
  const {row:{matter,history},steps,milestone}=find(10);
  const task=steps[0].task;
  const other={...task,id:uid(930),title:'Follow up'};
  const facts=tasks=>reviewFacts(matter,history,tasks,milestone);
  const utc=new Date(task.due).toISOString();
  const more=utc.replace('.000Z','.000001Z');
  assert.deepEqual(facts([task,other]),facts([other,{...task,due:utc}]));
  assert.notDeepEqual(facts([task,other]),facts([other,{...task,due:more}]));
});

test('Blank status or absent stage requires human input and stays unmodified',()=>{
  const {data,uid,find}=setup();
  const m=data.matters.find(m=>m.id===uid(10));
  m.stage='';m.status='';
  assert.deepEqual(checkProgress(find(10)).missing,['file status','stage']);
  assert.equal(m.stage,'');assert.equal(m.status,'');
});

test('A recorded milestone beyond the current stage must be reconciled before checking',()=>{
  const {data,uid,find}=setup();
  const m=data.matters.find(m=>m.id===uid(10));
  m.stage='Intake';
  assert.equal(find(10).signal,'Complaint recorded');
  assert.deepEqual(checkProgress(find(10)).missing,['reconcile stage with recorded milestone']);
});

test('An entry date stays separate from the conversation day and changes need a recheck',()=>{
  const {data,find,date,uid}=setup();
  const first=find(10);
  const reach=first.row.history.reached;
  const entry=data.activity.find(a=>a.id===uid(911));
  const records=[{...entry,createdAt:date(0)},{...entry,id:uid(914),createdAt:date(-1)},
    {...entry,id:uid(913),matterId:uid(11),createdAt:date(-4)},
    {...entry,id:uid(912),createdAt:date(-3),summary:'Client contact attempted · '+reach}];
  const source=completionSource(records,uid(10),reach);
  assert.deepEqual(source,{id:uid(914),logged:date(-1)});
  const last=checkProgress({...first,source}).facts;
  const revised=checkProgress({...first,source:{...source,logged:date(0)}}).facts;
  assert.deepEqual(changedAreas(last,revised),['Client contact']);
  assert.equal(completionSource(records,uid(10),date(0)),undefined);
});
