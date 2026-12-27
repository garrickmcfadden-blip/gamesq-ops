'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildBrief } = require('../lib/daily-brief');
const { checkFiles } = require('../lib/file-check');
const { buildHandoff } = require('../lib/handoff');
const { buildDeskIndex, searchDesk } = require('../lib/desk-search');
const { openProjections, paymentRows, summarizeAmounts } = require('../lib/firm-economics');
const { listAgenda } = require('../lib/agenda');

// Stub only the select interface. Loading incomplete data may never write it back.
const api = require.resolve('../lib/supabase');
const client = {};
require.cache[api] = { loaded: true, exports: { supabase: client } };
const db = require('../lib/db');
const id = n => 'b73c3200-bbef-4567-a800-' + String(n).padStart(12,'0');
const today = '2027-03-03';

function stub(rows) {
  client.from = table => ({
    select() { return this; },
    order() { return this; },
    in() { return this; },
    range(start,end) {
      const data = rows[table] ?? [];
      return Promise.resolve({ data:data.slice(start,end+1), count:data.length, error:null });
    },
  });
}

test('legacy blanks keep the file visible and preserve unknown owners, actions, stage and dates',async()=>{
  const rows = {
    matters: [
      { id:id(1), title:null, client_name:'Pat Sample', claim_number:'QA-1', owner:null, stage:null,
        status:'Open', priority:null, archived:false, next_action:null, last_activity:null },
      { id:id(2), title:'QA matter two', client_name:null, status:'Open', archived:false },
    ],
    contacts: [{ id:id(3), matter_id:id(1), name:null, role:null }],
    tasks: [
      { id:id(4), matter_id:id(1), title:null, status:'open', priority:'low', due_at:null },
      { id:id(5), matter_id:id(2), title:'Check source', status:'waiting', priority:'high', owner:null, due_at:null },
    ],
    matter_notes: [{ id:id(6), matter_id:id(1), body:null }],
    activity_log: [{ id:id(7), matter_id:id(1), summary:null, activity_type:'note', created_at:null }],
    waiting_items: [{ id:id(8), matter_id:id(1), subject:null, waiting_on:null }],
    matter_milestones: [{ matter_id:id(1), medical_records_complete:'false', medical_bills_complete:null, records_first_ordered_at:'2027-01-15' }],
  };
  const original=structuredClone(rows);
  stub(rows);
  const matters=await db.fetchMatters(), tasks=await db.fetchTasks(), contacts=await db.fetchContacts();
  const activity=await db.fetchActivity(), milestones=await db.fetchMatterMilestones(), waitingOn=await db.fetchWaitingItems();
  const files=checkFiles(buildBrief(matters,milestones,activity,tasks,today,30),tasks,milestones,today);
  assert.equal(files.length,2);
  const file=files.find(item=>item.row.matter.id===id(1));
  assert.equal(file.signal,'Verify stage');
  assert.equal(file.steps[0].missing,'action & owner & date');
  assert.equal(file.row.history.reached,undefined);
  for(const field of ['owner','stage','title','priority','nextAction','lastActivity']) assert.equal(matters[0][field],'');
  assert.equal(matters[1].client,'');
  assert.equal(contacts[0].role,'');
  assert.equal(waitingOn[0].subject,'');
  const handoff=buildHandoff(matters[0], {tasks,activity,waitingOn,milestones},today);
  assert.equal(handoff.owner,'Unassigned');
  assert.equal(handoff.documents.records.label,'Unconfirmed');
  assert.equal(handoff.documents.bills.label,'Unconfirmed');
  assert.deepEqual(handoff.sources,[]);
  assert.equal(searchDesk(buildDeskIndex(matters,contacts,tasks),'QA-1')[0].matterId,id(1));
  assert.deepEqual(rows,original);
});

test('missing or malformed amounts cannot turn into recorded zero or a rounded receipt',async()=>{
  const amounts=[0,'0.00','-0.00',null,undefined,'','  ',false,'bad','0.009',12.345,1e10,'1020.24',-0.01];
  stub({
    matters:amounts.map((amount,i)=>({id:id(i),archived:false,status:'Active',projected_value:amount})),
    money_items:amounts.map((amount,i)=>({id:id(i+100),matter_id:id(i),amount,status:'Pending'})),
  });
  const matters=await db.fetchMatters(), entries=await db.fetchMoneyItems();
  for(const rows of [openProjections(matters),paymentRows(matters,entries).tracked]) {
    assert.deepEqual(rows.map(row=>row.amount), [
      0,0,0,null,null,null,null,undefined,undefined,undefined,undefined,undefined,1020.24,-0.01,
    ]);
    assert.deepEqual(summarizeAmounts(rows),{count:amounts.length,recorded:5,total:1020.23});
  }
});

test('invalid event dates are retained for inspection without rolling into another calendar day',async()=>{
  const invalid='2027-02-29T10:30:00Z';
  stub({events:[{id:id(9),matter_id:id(1),title:null,kind:null,starts_at:invalid},
    {id:id(10),matter_id:id(1),title:'No date',kind:'Event',starts_at:null}]});
  const events=await db.fetchEvents();
  assert.equal(events[0].startsAt,invalid);
  assert.equal(events[0].time,'Check date');
  assert.equal(events[1].time,'');
  assert.deepEqual(listAgenda([],[],[],events,'2027-01-01'),[]);
});
