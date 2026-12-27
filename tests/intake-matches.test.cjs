const { test } = require('node:test');
const assert = require('node:assert/strict');
const { intakeMatches } = require('../lib/intake-matches');

test('exact claim comparison ignores punctuation and case but preserves leading zeros', () => {
  const match = { client: 'Another Person', claimNumber: 'AZ-002.51' };
  const files = [match, { claimNumber: 'AZ-251' }, { claimNumber: 'AZ-002.510' }];
  assert.deepEqual(intakeMatches(files, '', ' az 002/51 '), [
    { matter: match, byClaim: true, byName: false },
  ]);
});

test('a name still matches for a different crash and for closed or archived matters', () => {
  const archived = { client: "Zoë O'Neill", archived: true, incidentDate: '2022-01-20' };
  const closed = { client: 'Zoë O’Neill', status: 'Closed', incidentDate: '2020-02-15' };
  const files = [archived, closed, { client: 'Zoë O’Neill Jr.' }, { client: 'ZoëO’Neill' }];
  assert.deepEqual(intakeMatches(files, '  ZOE\u0308   O’NEILL ', 'A-1'), [
    { matter: archived, byClaim: false, byName: true },
    { matter: closed, byClaim: false, byName: true },
  ]);
  assert.deepEqual(intakeMatches(files, 'O’Neill', ''), []);
});

test('one result per file, shared claims first, without reordering the directory', () => {
  const name = { client: 'Avery Hill', claimNumber: '11' };
  const claim = { client: 'Jamie Hill', claimNumber: '22' };
  const both = { client: 'Avery Hill', claimNumber: '22' };
  const files = Object.freeze([name, claim, both]);
  assert.deepEqual(intakeMatches(files, name.client, claim.claimNumber), [
    { matter: both, byClaim: true, byName: true },
    { matter: claim, byClaim: true, byName: false },
    { matter: name, byClaim: false, byName: true },
  ]);
});

test('blank or punctuation-only values cannot match each other or matter titles', () => {
  const files = [{ client: '', title: 'Example', claimNumber: '  ' }, { client: '-', claimNumber: '#' }];
  assert.deepEqual(intakeMatches(files, '', ''), []);
  assert.deepEqual(intakeMatches(files, '  - ', '#'), []);
  assert.deepEqual(intakeMatches(files, 'Example', ''), []);
});
