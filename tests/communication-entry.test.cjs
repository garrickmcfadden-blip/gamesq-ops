const test = require('node:test');
const assert = require('node:assert/strict');
const { communicationEntry, parseCommunication, readMailDate, parseMailDate } = require('../lib/communication-entry');
const { localDay } = require('../lib/calendar-day');

const day = '2026-12-22';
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
