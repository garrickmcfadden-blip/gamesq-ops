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
