const test = require('node:test');
const assert = require('node:assert/strict');
const { readPages } = require('../lib/read-pages');
const id = item => item;
test('follow a smaller server page cap through the last row', async ()=>{
  const items = ['a','b','c','d','e'];
  const received = await readPages(async start => ({ data:items.slice(start,start+2),count:5 }),id);
  assert.deepEqual(received,items);
  assert.deepEqual(await readPages(async()=>({data:[],count:0}),id),[]);
});
test('partial or inconsistent loads cannot look like a clear queue',async()=>{
  for(const issue of [{error:Error('offline')},{data:[],count:2},{data:['a'],count:2},{data:['b'],count:3},{data:['b'],count:null}]) {
    await assert.rejects(()=>readPages(async start=>start?issue:{data:['a'],count:2},id));
  }
});
