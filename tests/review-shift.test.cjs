'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {planReview,reviewInterval,applyReviewChange,samePair}=require('../lib/review-shift');
const {SEEDS,makeScenario,toWorkspace}=require('./scenarios/seeds.cjs');

function model(seed='A'){
  const s=makeScenario(seed),j=s.jobs.deadline;
  const pair={response:j.input.triggerDay,task:toWorkspace(s.db).tasks.find(t=>t.id===j.input.reviewId)};
  let actual=structuredClone(pair);
  const log=[];
  const store={
    read:async(matter,id)=>{
      assert.equal(matter,pair.task.matterId);
      assert.equal(id,pair.task.id);
      log.push('read');return structuredClone(actual);
    },
    changeResponse:async(id,before,after)=>{
      assert.equal(id,pair.task.matterId);assert.equal(actual.response,before);
      actual.response=after;log.push('date');return true;
    },
    changeTask:async(before,after)=>{
      assert.deepEqual(actual.task,before);
      actual.task=structuredClone(after);log.push('task');
    },
  };
  return {s,j,store,log,pair,actual,plan:planReview(pair,j.input.movedDay)};
}
for(const seed of SEEDS)test('Keep the original local interval and time on a verified pair '+seed,async()=>{
  const {pair,plan,actual,store,j,log}=model(seed);
  assert.equal(reviewInterval(pair),7);
  const result=await applyReviewChange(store,plan);
  assert.equal(result.state,'verified');
  assert.deepEqual(log,['read','date','read','task','read']);
  assert(samePair(actual,plan.after));
  const saved=new Date(actual.task.due);
  assert.equal(saved.getHours(),new Date(pair.task.due).getHours());
  assert.equal(actual.response,j.input.movedDay);
  assert.deepEqual(actual.task,{...pair.task,due:actual.task.due});
});
test('Untrusted preview cannot replace a task, change ownership or move an independent event',async()=>{
  const {pair,plan,store,log,j}=model();
  for(const m of [{title:'Another item'},{owner:'Doug'},{id:j.input.independentId},{due:pair.task.due},{status:'done'}]){
    const bad=structuredClone(plan);Object.assign(bad.after.task,m);
    assert.equal((await applyReviewChange(store,bad)).state,'stale');
  }
  assert.deepEqual(log,[]);
  for(const day of [pair.response,'2027-02-29','',undefined,'2027-05-27T00:00:00Z'])assert.equal(planReview(pair,day),undefined);
  for(const due of ['No due date',pair.response,pair.response+'T09:00:00','garbage'])assert.equal(reviewInterval({...pair,task:{...pair.task,due}}),undefined);
});
test('A stale task at either boundary prevents overwriting another operator',async()=>{
  for(const boundary of ['preflight','afterDate']){
    const {plan,store,actual,log}=model();
    if(boundary==='preflight')actual.task.owner='Doug';
    else {
      const original=store.changeResponse;
      store.changeResponse=async(...args)=>{await original(...args);actual.task.owner='Doug';return true;};
    }
    assert.equal((await applyReviewChange(store,plan)).state,'stale');
    assert.equal(log.includes('task'),false);
    if(boundary==='preflight')assert.equal(log.includes('date'),false);
    assert.equal(actual.task.owner,'Doug');
  }
});
test('A missing or ambiguous date receipt cannot release the task write',async()=>{
  for(const mode of ['lost','refused','concurrent']){
    const {plan,store,actual,log}=model();
    store.changeResponse=async()=>{
      if(mode!=='refused')actual.response=plan.after.response;
      if(mode==='concurrent')return false;
      throw new Error('missing receipt');
    };
    assert.equal((await applyReviewChange(store,plan)).state,mode==='refused'?'unchanged':'partial');
    assert(!log.includes('task'));
  }
});
test('A dropped task read or update triggers review, with no blind compensation',async()=>{
  for(const mode of ['receipt','partial','read']){
    const {plan,store,log,actual}=model();
    const original=store.changeTask;
    store.changeTask=async(...args)=>{
      if(mode!=='partial')await original(...args);
      if(mode==='read')store.read=async()=>{throw Error('offline');};
      throw Error('missing receipt');
    };
    const result=await applyReviewChange(store,plan);
    assert.equal(result.state,mode==='receipt'?'verified':mode==='read'?'unknown':'partial');
    assert.equal(log.filter(x=>x==='date').length,1);
    assert.equal(actual.response,plan.after.response);
  }
});
test('A paused response move preserves stored timestamp precision',()=>{
  const {pair,j}=model();
  const timestamp={...pair,response:pair.response+'T00:00:00+00:00',task:{...pair.task,due:pair.task.due.replace(':00-07:00',':00.321987-07:00')}};
  const planned=planReview(timestamp,j.input.movedDay);
  assert.equal(planned.after.response,j.input.movedDay+'T00:00:00+00:00');
  assert.match(planned.after.task.due,/\.321987Z$/);
});

test('Accept the same date saved at UTC midnight while guarding every other change',async()=>{
  const {sameResponse}=require('../lib/review-shift');
  const {plan,store,actual,j}=model();
  actual.response+='T00:00:00+00:00';
  const change=store.changeResponse;
  store.changeResponse=async(id,prior,next)=>change(id,prior,next+'T00:00:00.000000+00:00');
  const verified=await applyReviewChange(store,plan);
  assert.equal(verified.state,'verified');
  assert(samePair(plan.after,verified.actual));
  assert.equal(sameResponse(j.input.movedDay,j.input.movedDay+'T00:00:00.000001Z'),false);
  assert.equal(sameResponse('2027-05-20T00:00:00Z','2027-05-19T17:00:00-07:00'),false);
  assert.equal(sameResponse('No due date','No due date'),false);
  assert.equal(sameResponse('2027-02-29','2027-02-29'),false);
});
