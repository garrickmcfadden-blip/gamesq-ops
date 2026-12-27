import type { Matter } from './types';

export function claimKey(value = '') {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function nameKey(value = '') {
  // Preserve word boundaries and spelling. A shared surname is insufficient.
  return /[\p{L}\p{N}]/u.test(value)
    ? value.normalize('NFC').trim().replace(/\s+/gu, ' ').replace(/’/g, "'").toLowerCase()
    : '';
}

export function intakeMatches(matters: readonly Matter[], client: string, claimNumber: string) {
  const name = nameKey(client);
  const claim = claimKey(claimNumber);
  const matches: { matter: Matter; byClaim: boolean; byName: boolean }[] = [];
  if (!name && !claim) return matches;

  // Include closed files and other crashes. Neither a date nor a title
  // identifies a client, and multiple people can share a claim.
  for (const matter of matters) {
    const byClaim = !!claim && claimKey(matter.claimNumber) === claim;
    const byName = !!name && nameKey(matter.client) === name;
    if (byClaim || byName) matches.push({ matter, byClaim, byName });
  }
  return matches.sort((a, b) => Number(b.byClaim) - Number(a.byClaim) || Number(b.byName) - Number(a.byName));
}
