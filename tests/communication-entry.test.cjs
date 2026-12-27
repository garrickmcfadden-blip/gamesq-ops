const test = require('node:test');
const assert = require('node:assert/strict');
const { communicationEntry, parseCommunication, latestInboundSinceAttempt, readMailDate, parseMailDate } = require('../lib/communication-entry');
const { localDay } = require('../lib/calendar-day');

const day = '2026-12-22';
test('each inbound channel qualifies on the attempt day, without exposing the note or assuming an outcome', () => {
  for (const channel of ['text', 'email', 'call']) {
    const item = { id:'saved', ...communicationEntry('x', channel, 'Inbound', day, 'Possible carrier message', day) };
    assert.deepEqual(latestInboundSinceAttempt([item], 'x', day, day), {day, label:'Inbound ' + channel});
  }
});
test('latest inbound is chosen by reported day through today, independent of log order', () => {
  const rows = Object.freeze([
    {id:'a', matterId:'x', type:'note', summary:'Inbound text · 2026-12-20', createdAt:day},
    {id:'b', matterId:'x', type:'email', summary:'Inbound email · ' + day, createdAt:day},
    {id:'c', matterId:'x', type:'call', summary:'Inbound call · 2026-12-21', createdAt:day},
    {id:'d', matterId:'x', type:'call', summary:'Inbound call · 2026-12-23', createdAt:day},
  ]);
  assert.deepEqual(latestInboundSinceAttempt(rows, 'x', '2026-12-20', day), {day, label:'Inbound email'});
});
test('ignore unsaved, unrelated, malformed, outbound and earlier entries and require valid day bounds', () => {
  const row = {id:'saved', matterId:'x', type:'email', summary:'Inbound email · ' + day, createdAt:day};
  const ignored = [
    {...row, id:'activity-temporary'}, {...row, id:''}, {...row, matterId:'y'}, {...row, type:'call'},
    {...row, summary:'Outbound email · ' + day}, {...row, summary:'Inbound email · 2026-11-30'},
    {...row, summary:'Inbound email · 2026-11-31'}, {...row, summary:'Email received'},
  ];
  assert.equal(latestInboundSinceAttempt(ignored, 'x', '2026-12-01', day), undefined);
  for (const attempt of [undefined,'','2026-11-31','2026-12-01T10:00','2026-12-23']) {
    assert.equal(latestInboundSinceAttempt([row], 'x', attempt, day), undefined);
  }
  assert.equal(latestInboundSinceAttempt([row], 'x', day, '2026-12-32'), undefined);
});

test('all channels and directions preserve reported day independently of log day', () => {
  for (const channel of ['email','call','text']) for (const direction of ['Inbound','Outbound']) {
    const item = communicationEntry('selected', channel, direction, day, '  Shared   line  ', day);
    assert.equal(item.type, channel === 'text' ? 'note' : channel);
    assert.equal(item.summary, direction + ' ' + channel + ' · ' + day + ' · Shared line');
    assert.deepEqual(parseCommunication({...item, createdAt:'2026-12-24'}), { day, label:direction+' '+channel });
    assert.equal(parseCommunication({...item, type:'deadline'}), undefined);
  }
});
test('manual dates, directions, and summary length must be valid', () => {
  for (const date of ['','2026-12-23','2026-02-30','2026-01-01T09:00:00']) {
    assert.equal(communicationEntry('x','call','Inbound', date,'', day), undefined);
  }
  assert.equal(communicationEntry('x','text','',day,'',day), undefined);
  assert.equal(communicationEntry('x','text','Outbound',day,'x'.repeat(281),day), undefined);
  assert.equal(parseCommunication({type:'note', summary:'Client contact attempted · ' + day}), undefined);
});
test('offset conversion works across local midnight and rejects ambiguous dates', () => {
  const result = parseMailDate('Tue, 22 Dec 2026 00:15:42 +1400');
  assert.deepEqual(result,{day, zone:'+14:00', local:localDay(new Date('2026-12-21T10:15:42Z'))});
  for(const value of ['22 Dec 2026 00:05 -0000','22 Dec 2026 00:05 PST','22 Dec 2026 00:05 +1499',
      '31 Feb 2026 09:00 +0000','Sun, 22 Dec 2026 11:10 +0100','22 Dec 2026 24:00 +0000']) {
    assert.equal(parseMailDate(value), undefined);
  }
});
test('only a single bounded Date header is accepted, never content from the subject or body', async () => {
  const file = value => new File([value], 'example.eml');
  const date = 'Date: 22 Dec 2026 09:00 +0000';
  const data = 'Subject: private\r\nDate: Tue,\r\n 22 Dec 2026 09:00 +0000 (UTC)\r\n\r\n' + date + '\nprivate';
  const result = await readMailDate(file(data));
  assert.deepEqual(result,parseMailDate('22 Dec 2026 09:00 +0000'));
  for (const value of [date+'\n'+date+'\n\n','Subject: '+date+'\n\n'+date+'\n\n',date+'\n', 'X: '+ 'x'.repeat(65536)+'\n'+date+'\n\n']) {
    assert.equal(await readMailDate(file(value)),undefined);
  }
  assert.equal(await readMailDate(new File([data],'other.txt')),undefined);
});

const { recordedEmailDates, reviewMailDates, compareMailDates } = require('../lib/communication-entry');
const message = date => new File([
  'From: private@example.invalid\r\nSubject: Confidential\r\nDate: ' + date + '\r\n\r\nPrivate body',
], 'sensitive.eml');
const mail = n => message(n + ' Dec 2026 12:00 +0000');
const localFor = n => localDay(new Date('2026-12-' + n + 'T12:00:00Z'));

test('only actual dates of inbound or outbound emails recorded for the selected file can match', () => {
  const row = { matterId: 'x', type: 'email', createdAt: '2026-12-05', summary: 'Inbound email · 2026-12-02' };
  const selected = recordedEmailDates([
    row,
    {...row, summary:'Outbound email · 2026-12-03 · Follow up'},
    {...row, summary:'Inbound email · 2026-12-03'},
    {...row, matterId:'y', summary:'Outbound email · 2026-12-04'},
    {...row, type:'note', summary:'Inbound text · 2026-12-06'},
    {...row, type:'call', summary:'Outbound call · 2026-12-07'},
    {...row, summary:'Call about email · 2026-12-08'},
    {...row, summary:'Inbound email · 2026-02-31'},
  ], 'x');
  assert.equal(selected.matterId, 'x');
  assert.deepEqual([...selected.days], ['2026-12-02', '2026-12-03']);
});

test('batch yields only counts and local dates, grouped per day with invalid and future dates skipped', async () => {
  const badFile = {name:'secret.eml', slice() { throw new Error('private error'); }};
  const result = await reviewMailDates([
    mail(18), mail(17), mail(18), mail(25), badFile,
    message('Feb 30 2026'), new File(['not mail'], 'local.txt'),
  ], day);
  assert.deepEqual(result, {
    dates:[{day:localFor(18),count:2},{day:localFor(17),count:1}],
    future:1, unreadable:3,
  });
  assert.deepEqual(await reviewMailDates([],day), {dates:[],future:0,unreadable:0});
  assert.equal(await reviewMailDates([mail(18)],'invalid'),undefined);
});

test('newly recorded emails remove only their matching local day from the current gaps', async () => {
  const review = await reviewMailDates([mail(18), mail(18), mail(17)], day);
  const logged = communicationEntry('x','email','Outbound',localFor(18),'',day);
  const comparison = compareMailDates(review, recordedEmailDates([logged], 'x'));
  assert.deepEqual(comparison.gaps,[{day:localFor(17),count:1}]);
  assert.deepEqual(comparison.matches,[{day:localFor(18),count:2}]);
  const added = communicationEntry('x','email','Inbound',localFor(17),'',day);
  assert.equal(compareMailDates(review,recordedEmailDates([logged,added], 'x')).gaps.length,0);
  assert.equal(compareMailDates(review,recordedEmailDates([], 'x')).gaps.length,2);
  assert.equal(communicationEntry('x','email','',localFor(17),'',day),undefined);
});

test('abandoning a review stops further file reads and does not publish stale results', async () => {
  const controller = new AbortController();
  let reads = 0;
  const first = { name:'example.eml', slice() { reads++; controller.abort(); return mail(18); } };
  assert.equal(await reviewMailDates([first,first], day, controller.signal),undefined);
  assert.equal(reads,1);
});

test('clients, internal work and carrier replies stay separate on Today',()=>{
  const from = text => ({id:'synthetic', ...communicationEntry('x','text','Inbound',day,text,day)});
  for(const party of ['Provider','Carrier','Other']) {
    assert.equal(latestInboundSinceAttempt([from('['+party+'] reply')],'x',day,day),undefined);
  }
  for(const order of [[from('[Client] Confirmed'),from('Unknown')],[from('Unknown'),from('[Client] Confirmed')]]) {
    assert.deepEqual(latestInboundSinceAttempt(order,'x',day,day),{day,label:'Inbound text from client'});
  }
});
