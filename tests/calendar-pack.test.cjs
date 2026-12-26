const test = require('node:test');
const assert = require('node:assert/strict');
const { agendaSnapshot, calendarWindow, weekdayReview } = require('../lib/calendar-pack');

const today = '2027-12-27';
const clock = new Date('2027-12-27T07:59:59');
const row = (day, kind='Event') => ({
  day, kind, key:'confidential', client:'Synthetic Client', taskId:'private-id',
  matter:'case-id', label:'Sample\r\nATTENDEE:mailto:qa@example.invalid',
  owner:'Test User', time:'2027-12-28T12:34:00Z', notes:'Prohibited note'
});
function checkFormat(text, n) {
  assert.match(text,/^BEGIN:VCALENDAR\r\nVERSION:2.0\r\n/);
  assert.match(text,/END:VCALENDAR\r\n$/);
  assert(!text.replaceAll('\r\n','').includes('\n'));
  const lines = text.split('\r\n');
  assert(lines.every(line=>Buffer.byteLength(line)<=75));
  for(const line of ['BEGIN:VEVENT','END:VEVENT','SUMMARY:Review Mission Control',
    'CLASS:PRIVATE','TRANSP:TRANSPARENT','URL:https://mission.gamesqlaw.com/',
    'BEGIN:VALARM','ACTION:DISPLAY','END:VALARM']){
    assert.equal(lines.filter(l=>l===line).length,n,line);
  }
  assert.equal(new Set(lines.filter(l=>l.startsWith('UID:'))).size,n);
  assert.doesNotMatch(text,/confidential|Synthetic|private-id|case-id|Sample|ATTENDEE|example.invalid|Test User|123400|Prohibited|COUNT=/i);
}
test('weekday check-in uses the next local 8 AM on Monday through Friday, including month boundaries',()=>{
  const cases = [
    ['2027-12-27T07:59:59','20271227'], ['2027-12-27T08:00:00','20271228'],
    ['2027-12-31T15:00:00','20280103'], ['2028-01-01T01:00:00','20280103'],
    ['2028-01-02T21:00:00','20280103']
  ];
  for(const [now, date] of cases){
    const text=weekdayReview(new Date(now));
    checkFormat(text,1);
    assert(text.includes('DTSTART:'+date+'T080000\r\n'));
    assert(text.includes('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR\r\n'));
    assert(text.includes('TRIGGER:PT0S\r\n'));
  }
});
test('the snapshot covers the next fourteen calendar days and excludes internal targets and malformed dates',()=>{
  const records=[
    row('2027-12-26'),row(today),row('2028-01-11'),row('2028-01-10','Recorded'),
    row('2027-12-28','Task'),row('2028-01-02'),row('2028-01-03','Target'),
    row('2028-01-01','Unknown'),row('2027-12-32'),row('2028-01-02\r\nATTENDEE:invalid')
  ];
  assert.deepEqual(calendarWindow(today,records),{
    first:'2027-12-28',last:'2028-01-10',days:['2027-12-28','2028-01-02','2028-01-10']
  });
  const text=agendaSnapshot(today,records,clock);
  checkFormat(text,3);
  assert.deepEqual(text.match(/DTSTART:.+/g),['DTSTART:20271228T080000','DTSTART:20280102T080000','DTSTART:20280110T080000']);
  assert.equal(text.match(/TRIGGER:-P1D/g).length,3);
  assert.doesNotMatch(text,/RRULE/);
});
test('a single generic entry reveals no category, number of items, names, identifiers or source times',()=>{
  const day='2027-12-28';
  const many=[row(day,'Recorded'),row(day,'Task'),...Array(25).fill(row(day))];
  assert.equal(agendaSnapshot(today,many,clock),agendaSnapshot(today,[{day,kind:'Event'}],clock));
});
test('invalid or empty windows never export blank calendars',()=>{
  assert.throws(()=>agendaSnapshot(today,[row('2027-12-28','Target')]));
  assert.throws(()=>agendaSnapshot('not a day',[]));
  assert.throws(()=>weekdayReview(new Date(NaN)));
  assert.equal(calendarWindow('2028-02-15',[]).last,'2028-02-29');
});

const {snapshotStore, compareSnapshot, snapshotRepair, storageKey} = require('../lib/calendar-pack');
const original = calendarWindow(today, [row('2027-12-28'), row('2027-12-31'), row('2028-01-04')]);

test('only an explicit save stores the generic window, with no identifiers, categories, labels, times or counts', () => {
  const map = new Map([['unrelated', 'untouched']]);
  const store = snapshotStore(() => ({
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: key => map.delete(key)
  }));
  assert.equal(store.read(), null);
  assert.equal(map.size, 1);
  assert(store.write({...original, ...row(today), metadata:{name:'private'}}));
  assert.deepEqual(JSON.parse(map.get(storageKey)),{
    first:'2027-12-28', last:'2028-01-10', days:['2027-12-28','2027-12-31','2028-01-04']
  });
  assert.deepEqual(store.read(), original);
  assert.equal(store.write({...original,days:[clock.toISOString()]}), false);
  assert.deepEqual(store.read(), original);
  assert(store.clear());
  assert.equal(store.read(), null);
  assert.deepEqual([...map], [['unrelated','untouched']]);
});

test('corrupt browser data and blocked storage do not become active comparisons', () => {
  const unavailable = snapshotStore(() => { throw Error('blocked'); });
  assert.equal(unavailable.read(), 'unavailable');
  assert.equal(unavailable.write(original), false);
  assert.equal(unavailable.clear(), false);
  const invalid = [
    'null', 'bad json', ' '.repeat(301), JSON.stringify({...original, client:'unknown'}),
    JSON.stringify({...original, first:'2027-12-27'}),
    ...[[], [null], ['2027-12-28T00:00:00Z'], ['2027-12-32'], ['2028-01-11'],
      ['2027-12-28','2027-12-28'], ['2028-01-01','2027-12-28']].map(days=>JSON.stringify({...original,days}))
  ];
  for(const raw of invalid) {
    assert.equal(snapshotStore(()=>({getItem:()=>raw})).read(),'invalid');
  }
});

test('same-day edits, duplicate rows and internal targets never signal a new date', () => {
  const entries = original.days.map(day=>row(day,'Task'));
  entries.push(row(original.days[0],'Recorded'),row('2028-01-02','Target'));
  const diff = compareSnapshot(original,today,entries);
  assert.equal(diff.status,'current');
  assert.deepEqual(diff.missing,[]);
  assert.deepEqual(diff.removed,[]);
  assert.equal(diff.changedToday,false);
  assert.throws(()=>snapshotRepair(original,today,entries,clock));
});

test('repair only requests newly occupied days, preserving old removals if a date returns', () => {
  const entries = [row('2027-12-28'), row('2027-12-31'), row('2028-01-02'), row('2028-01-02','Task')];
  const diff = compareSnapshot(original,today,entries);
  assert.deepEqual(diff.added,['2028-01-02']);
  assert.deepEqual(diff.removed,['2028-01-04']);
  assert.deepEqual(diff.outside,[]);
  const repair = snapshotRepair(original,today,entries,clock);
  checkFormat(repair.text,1);
  assert.equal(repair.text,agendaSnapshot(today,[row('2028-01-02')],clock));
  assert.deepEqual(repair.record.days,['2027-12-28','2027-12-31','2028-01-02','2028-01-04']);
  const after = compareSnapshot(repair.record,today,entries);
  assert.deepEqual(after.missing,[]);
  assert.deepEqual(after.removed,['2028-01-04']);
  entries.push(row('2028-01-04'));
  assert.deepEqual(compareSnapshot(repair.record,today,entries).removed,[]);
  assert.throws(()=>snapshotRepair(repair.record,today,entries,clock));
});

test('as the window moves, distinguish changes in it, beyond it and today without treating the past as removed', () => {
  const now='2027-12-30';
  const entries=[row(now),row('2027-12-31'),row('2028-01-03'),row('2028-01-12'),row('2028-01-14')];
  const diff=compareSnapshot(original,now,entries);
  assert.equal(diff.status,'shifted');
  assert(diff.changedToday && diff.nowListed);
  assert.deepEqual(diff.added,['2028-01-03']);
  assert.deepEqual(diff.outside,['2028-01-12']);
  assert.deepEqual(diff.removed,['2028-01-04']);
  const {text,record}=snapshotRepair(original,now,entries,clock);
  checkFormat(text,2);
  assert.equal(text,agendaSnapshot(now,[row('2028-01-03'),row('2028-01-12')],clock));
  assert.deepEqual(record,{first:'2027-12-31',last:'2028-01-13',days:['2027-12-31','2028-01-03','2028-01-04','2028-01-12']});
  assert.equal(compareSnapshot(record,now,entries).status,'current');
  assert(compareSnapshot(original,'2027-12-28',[]).changedToday);
  assert.equal(compareSnapshot(original,'2028-01-10',[]).status,'ends today');
});

test('expired snapshots never claim past days disappeared or link their old reminders to new work', () => {
  const now='2028-01-11';
  const entries=[row('2028-01-12')];
  const diff=compareSnapshot(original,now,entries);
  assert.equal(diff.status,'expired');
  assert.deepEqual(diff.removed,[]);
  assert.deepEqual(diff.added,[]);
  assert.deepEqual(diff.outside,['2028-01-12']);
  assert.deepEqual(snapshotRepair(original,now,entries,clock).record,calendarWindow(now,entries));
  assert.throws(()=>snapshotRepair(original,now,[],clock));
});
