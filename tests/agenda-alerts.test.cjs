const test = require('node:test');
const assert = require('node:assert/strict');
const { createAgendaAlerts, summaryText } = require('../lib/agenda-alerts');
const { listAgenda } = require('../lib/agenda');

const today = '2027-01-02';
const next = '2027-01-03';
const at = (day, hour = '10') => new Date(day + 'T' + hour + ':00:00');
function sample(permission = 'default') {
  const sent = [], states = [];
  class Fake {
    static permission = permission;
    static prompts = 0;
    static async requestPermission() { Fake.prompts++; return Fake.permission = 'granted'; }
    constructor(title, options) { sent.push(this); this.title = title; this.options = options; }
    close() { this.closed = true; }
  }
  const session = createAgendaAlerts(Fake, s => states.push(s));
  const tick = (day = today, hour, read = () => [{kind:'Event', day, label:'Private'}]) =>
    session.tick(day, read, at(day, hour));
  return { Fake, session, states, sent, tick };
}

test('only open tasks due through today and today’s events and recorded dates count', () => {
  const matterId = 'confidential';
  const items = listAgenda(
    [{id:matterId, statute:today, client:'Example Client'}],
    [{matterId, trialDate:next}],
    ['open','in_progress','done','open'].map((status, id) => ({
      id, matterId, status, title:'Private', due:['2027-01-01', today, today, next][id]
    })),
    [{id:'sensitive', matterId, startsAt:today, title:'Confidential event'}], today);
  items.push({day:today, kind:'Target'}, {day:next, kind:'Event'}, {day:'invalid', kind:'Task'});
  assert.equal(summaryText(items,today),'2 open tasks due through today · 1 event today · 1 recorded date today. Verify your calendar.');
});

test('permission alone, page load, focus and timer cannot opt the user in', async () => {
  for (const permission of ['default','granted']) {
    const {session, tick, sent, Fake, states} = sample(permission);
    session.check(); tick();
    assert.deepEqual(states, ['off']);
    assert.equal(Fake.prompts,0);
    assert.equal(sent.length,0);
    await Promise.all([session.enable(), session.enable()]);
    tick(); tick();
    assert.equal(Fake.prompts, permission === 'default' ? 1 : 0);
    assert.equal(sent.length,1);
    assert.deepEqual(sent[0].options,{body:'0 open tasks due through today · 1 event today · 0 recorded dates today. Verify your calendar.'});
    assert.equal(sent[0].title,'Mission Control');
    session.disable(); tick(next);
    assert(sent[0].closed);
    assert.equal(sent.length,1);
  }
});

test('one immediate test, then at most one summary per day after 8 local, no stale catch-up', async () => {
  const {session, tick, sent} = sample('granted');
  await session.enable();
  tick(today,'06',()=>[]);
  assert.match(sent[0].options.body,/No matching items/);
  tick(today,'09'); tick(next,'07');
  session.tick(today,()=>{throw Error('stale day')},at(next));
  tick(next,'08',()=>[]);
  assert.equal(sent.length,1);
  tick(next,'11'); tick(next,'12');
  assert.equal(sent.length,2);
  assert(sent[0].closed);
  session.dispose(); tick('2027-01-08');
  assert(sent[1].closed);
  assert.equal(sent.length,2);
});

test('unsupported, blocked, dismissed and revoked permissions produce no unauthorized alerts', async () => {
  const states=[];
  const unavailable = createAgendaAlerts(undefined,s=>states.push(s));
  await unavailable.enable();
  assert.deepEqual(states,['unsupported']);
  const s=sample('denied');
  await s.session.enable(); s.tick();
  assert.equal(s.states.at(-1),'blocked');
  assert.equal(s.Fake.prompts,0);
  s.Fake.permission='default';
  s.Fake.requestPermission=async()=>'default';
  await s.session.enable(); s.tick();
  assert.equal(s.states.at(-1),'dismissed');
  assert.equal(s.sent.length,0);
  s.Fake.permission='granted';
  await s.session.enable(); s.tick();
  s.Fake.permission='denied'; s.tick(next);
  assert.equal(s.states.at(-1),'blocked');
  assert.equal(s.sent.length,1);
  assert(s.sent[0].closed);
});

test('late permission after logout is ignored and notification failures stop reminders', async () => {
  const a=sample();
  let resolve;
  a.Fake.requestPermission=()=>new Promise(done=>{resolve=done});
  const pending=a.session.enable();
  a.session.dispose(); resolve('granted'); await pending;
  a.tick();
  assert(!a.states.includes('on'));
  assert.equal(a.sent.length,0);
  const b=sample('granted');
  await b.session.enable(); b.tick(); b.sent[0].onerror(); b.tick(next);
  assert.equal(b.states.at(-1),'failed');
  assert.equal(b.sent.length,1);
  class Unsupported extends b.Fake { constructor(){throw new TypeError('Unavailable')} }
  const c=createAgendaAlerts(Unsupported, s=>b.states.push(s));
  await c.enable(); c.tick(today,()=>[],at(today));
  assert.equal(b.states.at(-1),'failed');
});
