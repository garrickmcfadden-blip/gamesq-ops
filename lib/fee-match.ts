import { localDay } from './calendar-day';

type Posting = { day: string; cents: number };
type Failure = { ok: false; error: string };
export type FeeMatchRow = {
  ref: string;
  book?: Posting;
  deposit?: Posting;
  issue: 'matched' | 'missing-deposit' | 'missing-book' | 'amount';
};
export type FeeMatch = Failure | {
  ok: true;
  bookCents: number;
  depositCents: number;
  matchedCents: number;
  matched: number;
  rows: FeeMatchRow[];
};

function isDay(day: string) {
  return typeof day === 'string' && day >= '0001-01-01' && localDay(day) === day;
}

// Convert digits directly. Multiplying a decimal dollar amount by 100 can
// change cents even when the resulting integer is within the safe range.
function readAmount(text: string) {
  if (!/^[+-]?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(text)) return;
  const [whole, fraction = ''] = text.split('.');
  const cents = Number(whole + fraction.padEnd(2, '0'));
  if (Number.isSafeInteger(cents)) return cents === 0 ? 0 : cents;
}

function readList(text: string, source: 'Ledger' | 'Deposits', start: string, end: string) {
  const lines = text.split(/\r\n?|\n/);
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  const postings = new Map<string, Posting>();
  let total = 0;
  for (const [index, line] of lines.entries()) {
    const fail = (reason: string): Failure => ({ ok: false, error: `${source} row ${index + 1} ${reason}` });
    // Normalize horizontal whitespace without collapsing empty CSV fields.
    const fields = line.trim().replace(/[ \t]+/g, ' ').split(/ ?, ?| /);
    if (fields.length !== 3) return fail('needs a date, a reference and an amount.');
    const [day, ref, amount] = fields;
    if (!isDay(day)) return fail('needs a valid date in YYYY-MM-DD format.');
    if (day < start || day > end) return fail('is outside the selected period.');
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(ref)) return fail('needs a reference of 1 to 40 letters, digits, hyphens or underscores.');
    if (postings.has(ref)) return fail('has a duplicate reference.');
    const cents = readAmount(amount);
    if (cents === undefined) return fail('needs a valid dollar amount with at most two decimal places.');
    total += cents;
    if (!Number.isSafeInteger(total)) return fail('puts the total outside the safe range for cents.');
    postings.set(ref, { day, cents });
  }
  return { ok: true as const, total, postings };
}

export function reconcileFees(ledger: string, deposits: string, start: string, end: string): FeeMatch {
  if (!isDay(start) || !isDay(end)) return { ok: false, error: 'Enter a valid start and end date.' };
  if (start > end) return { ok: false, error: 'The end date must be on or after the start date.' };
  const books = readList(ledger, 'Ledger', start, end);
  if (!books.ok) return books;
  const bank = readList(deposits, 'Deposits', start, end);
  if (!bank.ok) return bank;

  const rows: FeeMatchRow[] = [];
  let matchedCents = 0, matched = 0;
  for (const [ref, book] of books.postings) {
    const deposit = bank.postings.get(ref);
    if (!deposit) {
      rows.push({ ref, book, issue: 'missing-deposit' });
    } else if (book.cents !== deposit.cents) {
      rows.push({ ref, book, deposit, issue: 'amount' });
    } else {
      matchedCents += book.cents;
      if (!Number.isSafeInteger(matchedCents)) {
        return { ok: false, error: `Ledger row ${rows.length + 1} puts the matched total outside the safe range for cents.` };
      }
      matched++;
      rows.push({ ref, book, deposit, issue: 'matched' });
    }
  }
  for (const [ref, deposit] of bank.postings) {
    if (!books.postings.has(ref)) rows.push({ ref, deposit, issue: 'missing-book' });
  }
  return { ok: true, bookCents: books.total, depositCents: bank.total, matchedCents, matched, rows };
}
