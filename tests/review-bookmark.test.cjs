'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {makeScenario,toWorkspace}=require('./scenarios/seeds.cjs');
const {buildBrief}=require('../lib/daily-brief.ts');
const {checkFiles}=require('../lib/file-check.ts');
const {advanceReview,checkProgress,reviewEntries,startReview}=require('../lib/file-review.ts');
const {saveReviewBookmark,restoreReviewBookmark}=require('../lib/review-bookmark.ts');

function setup() {
  const {db,uid,today,date}=makeScenario();
  const viewer=uid(901);
  const {matters,milestones,activity,tasks}=toWorkspace(db);
  activity.push({id:uid(911),type:'note',matterId:uid(10),summary:'Client conversation completed · '+date(-2)});
  const files=checkFiles(buildBrief(matters,milestones,activity,tasks,today,30),tasks,milestones,today);
  const selected=[10,3,1].map(n=>files.find(f=>f.row.matter.id===uid(n)));
  const first=startReview(selected,'Quinn Fox TEST-A-4410 private search');
  const checked=advanceReview(first,files,checkProgress(selected[0]).facts);
  const session=advanceReview(checked,files);
  return {files,selected,viewer,today,date,uid,session};
}
const states=(session,files)=>reviewEntries(session,files).map(e=>e.state);

test('Review bookmark is opaque, account-bound, date-bound and different on each save',async()=>{
  const {files,selected,viewer,today,date,uid,session}=setup();
  const raw=await saveReviewBookmark(session,viewer,today);
  assert.notEqual(raw,await saveReviewBookmark(session,viewer,today));
  assert(raw.length<560);
  const {matter}=selected[0].row;
  for (const value of [viewer,today,date(-2),...session.ids,session.label,matter.client,matter.title,
    matter.claimNumber,matter.stage,matter.nextAction,selected[0].steps[0].task.title,'Garrick','Doug']) {
    assert(!raw.includes(value));
  }
  for (const [id,day] of [[uid(902),today],['',today],[viewer,date(1)],[viewer,date(-1)],[viewer,'2027-02-30']]) {
    assert.equal(await restoreReviewBookmark(raw,files,id,day),undefined);
  }
});

test('Resume in original order, excluding new files, preserving the cursor, deferral and summary',async()=>{
  const {files,viewer,today,session}=setup();
  const shuffled=[...files].reverse();
  const restore=async s=>restoreReviewBookmark(await saveReviewBookmark(s,viewer,today),shuffled,viewer,today);
  const resumed=await restore(session);
  assert.deepEqual(resumed,{...session,paused:true,label:'Saved review'});
  assert.deepEqual(states(resumed,shuffled),['reviewed','deferred','remaining']);
  const summary=await restore(advanceReview(resumed,shuffled));
  assert.equal(summary.current,undefined);
  assert.deepEqual(states(summary,shuffled),['reviewed','deferred','deferred']);
});

test('An edit or incomplete evidence requires another check, even after a second reload',async()=>{
  const {files,viewer,today,date,session}=setup();
  const raw=await saveReviewBookmark(session,viewer,today);
  for(const edit of [
    f=>f.row.matter.client='Updated name',
    f=>f.row.matter.stage='Demand',
    f=>f.row.history.reached=date(-1),
    f=>delete f.row.history.reached,
    f=>f.steps[0].task.owner='Doug',
    f=>f.steps.pop(),
    f=>f.milestone.discoveryResponsesDueAt=date(1),
  ]) {
    const updated=structuredClone(files);
    edit(updated.find(f=>f.row.matter.id===session.ids[0]));
    const resumed=await restoreReviewBookmark(raw,updated,viewer,today);
    assert.deepEqual(states(resumed,updated),['changed','deferred','remaining']);
    const reloaded=await restoreReviewBookmark(await saveReviewBookmark(resumed,viewer,today),updated,viewer,today);
    assert.deepEqual(states(reloaded,updated),['changed','deferred','remaining']);
    assert.equal(advanceReview(reloaded,updated).current,session.ids[0]);
  }
});

test('Unavailable, closed and archived files retain neutral slots, without a checked outcome or a substitute',async()=>{
  const {files,selected,viewer,today,session}=setup();
  const raw=await saveReviewBookmark(session,viewer,today);
  selected[0].row.matter.status='Closed';
  selected[1].row.matter.archived=true;
  const visible=files.filter(f=>f!==selected[2]);
  const restored=await restoreReviewBookmark(raw,visible,viewer,today);
  assert.equal(restored.current,restored.ids[2]);
  assert.equal(restored.reviewed.size,0);
  assert.equal(restored.deferred.size,0);
  assert(restored.ids.every(id=>!session.ids.includes(id)));
  assert.deepEqual(states(restored,visible),Array(3).fill('unavailable'));
  const again=await restoreReviewBookmark(await saveReviewBookmark(restored,viewer,today),visible,viewer,today);
  assert.deepEqual(again,restored);
});

test('Unsupported, truncated, edited, oversized and ambiguous bookmarks fail closed',async()=>{
  const {files,viewer,today,session}=setup();
  const raw=await saveReviewBookmark(session,viewer,today);
  const invalid=['',null,'null','{}','[]',raw.slice(1),' '.repeat(150000)+raw];
  for(const change of [
    v=>v[0]=2,v=>v[1]='unused',v=>v[2]=0,v=>v[2]=1.1,v=>v[2]=v[3].length,
    v=>v[3][1][1]='pending',v=>v[3].reverse(),v=>v[3][0]=v[3][1],v=>v[3][0][1]='yes',
    v=>v[3]=[],v=>v[4]='a'.repeat(64),v=>v.push(1),
  ]) {
    const value=JSON.parse(raw);
    change(value);
    invalid.push(JSON.stringify(value));
  }
  for(const value of invalid) assert.equal(await restoreReviewBookmark(value,files,viewer,today),undefined);
  assert.equal(await restoreReviewBookmark(raw,files.concat(files[0]),viewer,today),undefined);
});

test('Reject missing identity or date and invalid, duplicate, conflicting or oversized sessions',async()=>{
  const {viewer,today,uid,session}=setup();
  for (const [id,day] of [['',today],[viewer,'2027-02-30'],[viewer,today+'T00:00:00Z']]) {
    await assert.rejects(saveReviewBookmark(session,id,day));
  }
  for(const next of [
    {ids:[]},{ids:[...session.ids,session.ids[0]]},{ids:[...session.ids,'private']},
    {current:uid(900)},{deferred:new Set([uid(900)])},{deferred:new Set([session.ids[0]])},
    {ids:Array.from({length:1001},(_,i)=>uid(i))},
  ]) await assert.rejects(saveReviewBookmark({...session,...next},viewer,today));
});
