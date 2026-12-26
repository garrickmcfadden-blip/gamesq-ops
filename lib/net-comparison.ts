export const netFields = [
  ['gross', 'Gross offer'],
  ['fee', 'Attorney fee'],
  ['costs', 'Case costs'],
  ['liens', 'Estimated liens'],
  ['other', 'Other obligations'],
] as const;

export type NetField = typeof netFields[number][0];
export type Offer = Record<NetField, string>;

export function blankOffer(): Offer {
  return { gross: '', fee: '', costs: '', liens: '', other: '' };
}

// Blank is unknown. Only explicit dollar amounts enter the calculation.
export function readCents(raw: string): number | null | 'invalid' {
  const value = raw.trim();
  if (!value) return null;
  if (!/^\$?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return 'invalid';
  const [whole, fraction = ''] = value.replace(/[$,]/g, '').split('.');
  // Bound all five entries so totals and differences remain safe integer cents.
  if (whole.length > 12) return 'invalid';
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function estimateNet(offer: Offer) {
  const invalid: NetField[] = [];
  const missing: NetField[] = [];
  let total = 0;
  for (const [field] of netFields) {
    const cents = readCents(offer[field]);
    if (cents === null) missing.push(field);
    else if (cents === 'invalid') invalid.push(field);
    else total += field === 'gross' ? cents : -cents;
  }
  return { invalid, missing, net: invalid.length || missing.length ? null : total };
}

export function compareOffers(current: Offer, alternative: Offer) {
  const a = estimateNet(current);
  const b = estimateNet(alternative);
  return {
    estimates: [a, b],
    difference: a.net === null || b.net === null ? null : b.net - a.net,
  };
}
