export const netFields = [
  ['gross', 'Gross offer'],
  ['fee', 'Attorney fee'],
  ['costs', 'Case costs'],
  ['liens', 'Estimated liens'],
  ['other', 'Other obligations'],
] as const;

export type NetField = typeof netFields[number][0];
export type FeeMethod = 'flat' | 'gross' | 'after-costs';
export type CostLine = { label: string; amount: string };
export type LienLine = CostLine & { status: 'none' | 'proposed' | 'confirmed'; reduction: string };
export type Offer = Record<NetField, string> & {
  method?: FeeMethod;
  percent?: string;
  costItems?: CostLine[];
  lienItems?: LienLine[];
};
export type Entry = number | null | 'invalid';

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

// Keep six decimal places of a percentage as an integer. Only the final fee
// rounds to cents. Multiplication can exceed Number.MAX_SAFE_INTEGER.
export function readPercent(raw: string): Entry {
  const text = raw.trim();
  if (!text) return null;
  if (!/^(?:\d{1,3}(?:\.\d{0,6})?|\.\d{1,6})%?$/.test(text)) return 'invalid';
  const [whole, fraction = ''] = text.replace('%', '').split('.');
  const rate = Number(whole) * 1_000_000 + Number(fraction.padEnd(6, '0'));
  return rate <= 100_000_000 ? rate : 'invalid';
}

function feeAtRate(base: Entry, rate: Entry): Entry {
  if (rate === 'invalid' || (typeof base === 'number' && base < 0)) return 'invalid';
  if (typeof base !== 'number' || rate === null) return null;
  return Number((BigInt(base) * BigInt(rate) + BigInt(50_000_000)) / BigInt(100_000_000));
}

function sum(values: Entry[]): Entry {
  let total = 0;
  let incomplete = !values.length;
  for (const value of values) {
    if (value === 'invalid') return 'invalid';
    if (value === null) incomplete = true;
    else total += value;
    // Each category has the same range as one plain dollar entry.
    if (total > 99_999_999_999_999) return 'invalid';
  }
  return incomplete ? null : total;
}

export function readReduction(line: LienLine): Entry {
  if (line.status === 'none') return 0;
  const amount = readCents(line.amount);
  const reduction = readCents(line.reduction);
  if (typeof amount === 'number' && typeof reduction === 'number' && reduction > amount) return 'invalid';
  return reduction;
}

export function estimateNet(offer: Offer) {
  const gross = readCents(offer.gross);
  const other = readCents(offer.other);
  // Itemized amounts replace the aggregate entry. An empty item list is unknown.
  const costs = offer.costItems ? sum(offer.costItems.map(row => readCents(row.amount))) : readCents(offer.costs);
  const liens = offer.lienItems ? sum(offer.lienItems.map(row => readCents(row.amount))) : readCents(offer.liens);
  const reductions = (status: LienLine['status']) => offer.lienItems
    ? sum(offer.lienItems.map(row => row.status === status ? readReduction(row) : 0)) : 0;
  const confirmed = reductions('confirmed');
  const proposed = reductions('proposed');
  const basis = offer.method === 'after-costs'
    ? (typeof gross === 'number' && typeof costs === 'number' ? gross - costs : null)
    : gross;
  const fee = !offer.method || offer.method === 'flat'
    ? readCents(offer.fee) : feeAtRate(basis, readPercent(offer.percent ?? ''));

  const invalid: NetField[] = [];
  const missing: NetField[] = [];
  const fields = { gross: [gross], fee: [fee], costs: [costs], liens: [liens, confirmed, proposed], other: [other] };
  for (const [field] of netFields) {
    if (fields[field].includes('invalid')) invalid.push(field);
    else if (fields[field].includes(null)) missing.push(field);
  }
  const conservativeLiens = typeof liens === 'number' && typeof confirmed === 'number' ? liens - confirmed : null;
  const possibleLiens = conservativeLiens !== null && typeof proposed === 'number' ? conservativeLiens - proposed : null;
  const net = typeof gross === 'number' && typeof fee === 'number' && typeof costs === 'number'
    && conservativeLiens !== null && typeof other === 'number' && possibleLiens !== null
    ? gross - fee - costs - conservativeLiens - other : null;
  const possibleNet = net !== null && typeof proposed === 'number' ? net + proposed : null;
  return { invalid, missing, gross, fee, basis, costs, liens, confirmed, proposed, conservativeLiens, possibleLiens, other, net, possibleNet };
}

export type Estimate = ReturnType<typeof estimateNet>;

export function compareOffers(current: Offer, alternative: Offer) {
  const a = estimateNet(current);
  const b = estimateNet(alternative);
  return {
    estimates: [a, b],
    difference: a.net === null || b.net === null ? null : b.net - a.net,
    possibleDifference: a.possibleNet === null || b.possibleNet === null ? null : b.possibleNet - a.possibleNet,
  };
}
