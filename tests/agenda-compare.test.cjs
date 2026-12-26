const test = require('node:test');
const assert = require('node:assert/strict');
const { compareAgenda } = require('../lib/agenda-compare');

const row = (key, change={}) => Object.freeze({
  key, kind:'Event', client:'Example Client', label:'Practice meeting',
  matter:'matter-example', day:'2028-02-29', ...change
});

test('reordering and equivalent instants are unchanged, including database precision and day-crossing offsets', () => {
  const first = row('one',{time:'2028-02-29T19:00:00.123456-07:00'});
  const second = row('two',{time:'2028-02-29T09:15-0700'});
  const loaded = Object.freeze([first, second, row('three')]);
  const current = Object.freeze([row('three'), row('two',{time:'2028-02-29 16:15:00+00'}),
    row('one',{time:'2028-03-01T02:00:00.123456Z'})]);
  assert.deepEqual(compareAgenda(loaded,current),[]);
  assert.deepEqual(compareAgenda([],[]),[]);
});

test('same-day time changes and new or removed times distinguish entries sharing a date and label', () => {
  const before = row('b',{time:'2028-02-29T10:00:00Z'});
  const after = row('b',{time:'2028-02-29T11:30:00Z'});
  const unchanged = row('a');
  const timed = row('c',{time:'2028-02-29T10:00:00.000001Z'});
  const floatingDay = row('c');
  assert.deepEqual(compareAgenda([timed,unchanged,before],[after,unchanged,floatingDay]), [
    {key:'b',kind:'updated',before,after}, {key:'c',kind:'updated',before:timed,after:floatingDay}
  ]);
  assert.equal(compareAgenda([floatingDay],[timed])[0].kind,'updated');
  assert.equal(compareAgenda([timed],[row('c',{time:'2028-02-29T10:00:00.000002Z'})])[0].kind,'updated');
});

test('moved days sort at the earlier affected day, with additions, removals and a deterministic tie breaker', () => {
  const earlier = row('later',{day:'2028-02-28'});
  const later = row('later',{day:'2028-03-15'});
  const old = row('sooner',{day:'2028-03-09'});
  const moved = row('sooner',{day:'2028-02-25'});
  const add = row('a',{day:'2028-02-26'});
  const drop = row('z',{day:'2028-02-26'});
  const expected = [
    {key:'sooner',kind:'updated',before:old,after:moved},
    {key:'a',kind:'added',after:add},
    {key:'z',kind:'removed',before:drop},
    {key:'later',kind:'updated',before:earlier,after:later}
  ];
  assert.deepEqual(compareAgenda([drop,old,earlier],[later,add,moved]),expected);
  assert.deepEqual(compareAgenda([earlier,old,drop],[moved,add,later]),expected);
});

test('assignment, title, kind, client and linked records each count as a change even on the same date', () => {
  const before=row('same');
  for (const patch of [{owner:'Person B'}, {label:'Different title'}, {kind:'Recorded'},
    {kind:'Target'}, {matter:'other-matter'}, {client:'Another example'}, {taskId:'new-link'}]) {
    const after=row('same',patch);
    assert.deepEqual(compareAgenda([before],[after]),[{key:'same',kind:'updated',before,after}]);
  }
});

test('duplicate or invalid keys and malformed values fail even on just one side, without leaking matter details', () => {
  const example=row('private-key');
  for (const invalid of [[example,example], [row(' ')], [row(undefined)], [row('x',{day:'2027-02-29'})],
    [row('x',{day:'2028-02-29T09:00:00Z'})], [row('x',{kind:'unknown'})], [row('x',{label:null})]]) {
    for (const [a,b] of [[invalid,[]],[[],invalid],[invalid,invalid]]) {
      assert.throws(()=>compareAgenda(a,b), err=>err instanceof Error && !/private-key|Example Client/.test(err.message));
    }
  }
});

test('a time without an offset, an impossible date or an invalid clock never compares as unchanged', () => {
  for (const time of [null,'',false,'tomorrow','2028-02-29','10:00','2028-02-29T10:00:00',
    '2027-02-29T12:00:00Z','2028-02-29T24:00Z','2028-02-29T09:70:00Z','2028-02-29T09:01:61Z',
    '2028-02-29T09:00:00+24:00','2028-02-29T09:00:00+01:61','2028-02-29T08:00:00.1234567Z']) {
    const rows=[row('e',{time})];
    assert.throws(()=>compareAgenda(rows,rows),/Agenda time/);
    assert.throws(()=>compareAgenda([],rows),/Agenda time/);
    assert.throws(()=>compareAgenda(rows,[]),/Agenda time/);
  }
});
