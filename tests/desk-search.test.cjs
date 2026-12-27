'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildDeskIndex, searchDesk } = require('../lib/desk-search');

function file(id, client, extra = {}) {
  return { id, client, title: 'Intersection collision', stage: 'Treatment', status: 'Active',
    incidentDate: '2025-01-12', ...extra };
}
const ids = hits => hits.map(hit => hit.matterId);

test('exact claim outranks a matching name, prefix, longer claim, title and task without dropping leading zeros', () => {
  const files = Object.freeze([
    file('1', 'Az 0051'), file('2', 'Az 0051 Partners'),
    file('3', 'Aaron Examples', { claimNumber: 'AZ-0051/9' }),
    file('4', 'Zoe Example', { claimNumber: 'AZ-00.51', title: 'AZ 0051' }),
    file('5', 'Ari Practice', { claimNumber: 'AZ-51' }),
  ]);
  const index = buildDeskIndex(files, [], [{ id: 't', matterId: '2', title: 'AZ 0051', status: 'open' }]);
  const hits = searchDesk(index, ' az 00/51 ');
  assert.equal(hits[0].matterId, '4');
  assert.equal(hits[0].reason, 'Exact claim');
  assert.equal(hits[0].description.includes('Claim AZ-00.51'), true);
  assert(hits[0].score > hits[1].score);
  assert.equal(ids(hits).filter(id => id === '4').length, 1);
  assert.deepEqual(ids(searchDesk(index, 'AZ-51')), ['5']);
  assert.equal(searchDesk(index, 'AZ 0051').find(h => h.taskId)?.taskId, 't');
});

test('a complete US number wins with or without country code and identifies the right contact', () => {
  const files = [file('1', '6025550199'), file('2', 'Alex', { adjusterPhone: '602-555-0199 x28' }),
    file('3', 'Taylor', { adjusterName: 'Sky River', adjusterPhone: '602-555-0101' })];
  const index = buildDeskIndex(files, [
    { matterId: '3', role: 'provider', name: 'Prairie Clinic', phone: '+1 (602) 555-0199', email: 'test+2@example.invalid' },
    { matterId: '1', role: 'client', name: '6025550199', email: 'test2@example.invalid' },
  ], []);
  const hits = searchDesk(index, '(602) 555 0199');
  assert.equal(hits[0].matterId, '3');
  assert(hits[0].score > hits[1].score);
  assert.equal(hits[0].reason, 'Provider phone · Prairie Clinic · ending 0199');
  assert.equal(searchDesk(index, '+1 602 555 0101')[0].reason, 'Adjuster phone · Sky River · ending 0101');
  assert.equal(searchDesk(index, 'sky river')[0].reason, 'Adjuster · Sky River');
  assert.equal(searchDesk(index, 'Prairie')[0].reason, 'Provider · Prairie Clinic');
  assert.deepEqual(ids(searchDesk(index, 'TEST+2@EXAMPLE.INVALID')), ['3']);
  assert.equal(searchDesk(index, 'TEST+2@EXAMPLE.INVALID')[0].reason, 'Provider email · Prairie Clinic');
  assert(!JSON.stringify(hits).includes('example.invalid'));
  assert(!JSON.stringify(hits).includes('555-0199'));
  assert.deepEqual(searchDesk(index, '0199test'), [], 'No implicit concatenation of contact fields');
});

test('same names and shared identifiers tie even when data arrives in the other order', () => {
  const files = [file('1', 'Zöe O’Neil', { claimNumber: 'Q-111' }),
    file('2', "Zoe O'Neil", { incidentDate: '2023-11-02', claimNumber: 'Q-111' })];
  const contacts = files.map(f => ({ matterId: f.id, role: 'client', name: f.client, phone: '602-555-0123' }));
  const index = buildDeskIndex(files, contacts, []);
  for (const text of ['ZOE ONEIL', 'oneil', 'Q111', '6025550123']) {
    const hits = searchDesk(index, text);
    assert.equal(hits.length, 2);
    assert.equal(hits[0].score, hits[1].score);
    assert.deepEqual(hits, searchDesk(buildDeskIndex([...files].reverse(), contacts, []), text));
    assert.match(hits.find(h => h.matterId === '1').description, /Crash Jan 12, 2025/);
    assert.match(hits.find(h => h.matterId === '2').description, /Crash Nov 2, 2023/);
  }
  for (const text of ['Zoe ONeil 2023', '2023-11-02 Zoe', 'oneil 11/2/2023', 'Zoe Nov 2, 2023']) {
    assert.deepEqual(ids(searchDesk(index, text)), ['2'], text);
  }
});

test('client plus one intact clue, calendar boundaries and missing dates', () => {
  const index = buildDeskIndex([
    file('1', 'Jamie North', { incidentDate: '2025-11-02', claimNumber: 'QA/7701' }),
    file('2', 'Jamie North', { claimNumber: 'QA/7702' }),
    file('3', 'Jamie North', { incidentDate: '', claimNumber: 'QA/7703' }),
  ], [
    { matterId: '1', role: 'witness', name: 'Gray West', phone: '602-555-0123' },
    { matterId: '1', role: 'witness', name: 'Blue West', phone: '480-555-0124' },
  ], []);
  assert.deepEqual(ids(searchDesk(index, 'North 1/12/2025')), ['2']);
  assert.deepEqual(ids(searchDesk(index, 'North 11/2/2025')), ['1']);
  assert.deepEqual(ids(searchDesk(index, 'Jamie 01/12/2025')), ['2']);
  assert.deepEqual(ids(searchDesk(index, 'North QA 7701')), ['1']);
  assert.deepEqual(ids(searchDesk(index, 'North (602) 555-0123')), ['1']);
  assert.deepEqual(searchDesk(index, 'North 602 555 0124'), []);
  assert.deepEqual(searchDesk(index, 'Jamie 2/30/2025'), []);
  assert.match(searchDesk(index, 'QA-7703')[0].description, /Crash date missing/);
});

test('only linked visible files and unfinished tasks, including closed unarchived matters', () => {
  const index = buildDeskIndex([
    file('1', 'Archived sentinel', { archived: true }),
    file('2', 'Closed file', { status: 'Closed', notes: [{ body: 'Private sentinel' }] }),
  ], [{ name: 'Unlinked sentinel' }, { matterId: '1', name: 'Hidden sentinel' }], [
    { id: '1', matterId: '1', status: 'open', title: 'Archived task sentinel' },
    { id: '2', matterId: '2', status: 'done', title: 'Done sentinel' },
    { id: '3', matterId: 'missing', status: 'open', title: 'Orphan sentinel' },
    { id: '4', matterId: '2', status: 'waiting', title: 'File a receipt', owner: 'Doug' },
  ]);
  assert.deepEqual(searchDesk(index, 'sentinel'), []);
  assert.deepEqual(ids(searchDesk(index, '')), ['2']);
  assert.deepEqual(searchDesk(index, ' - / '), []);
  assert.equal(searchDesk(index, 'receipt')[0].reason, 'Open task · Doug');
  assert.equal(searchDesk(index, 'closed receipt')[0].taskId, '4');
  assert.match(searchDesk(index, 'closed receipt')[0].description, /Closed file · Crash Jan 12, 2025/);
});
