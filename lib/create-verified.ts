import type { supabase } from './supabase';
import { dueKey } from './task-saves';

// Both amount and projected_value are numeric(12,2). Blank means absent.
// A malformed amount must never silently become NULL or zero.
export function parseMoneyAmount(raw?: string): number | null | undefined {
  if (raw === undefined) return null;
  if (typeof raw !== 'string') return;
  const value = raw.trim();
  if (!value) return null;
  if (!/^(?:[+-]?\$?|\$[+-])(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return;
  const dollars = Number(value.replace(/[$,]/g, ''));
  if (Math.abs(dollars) < 10_000_000_000) return dollars === 0 ? 0 : dollars;
}

type Table = 'contacts' | 'waiting_items' | 'money_items';
type Entry = { id: string; matter_id: string } & Record<string, string | number | null>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isRecordId(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value);
}

// Milestone dates use the existing UTC midnight convention. Compare timed
// fields by instant, retaining PostgreSQL microseconds across offset changes.
function timestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' || value === 'No due date') return;
  try { return dueKey(value.length === 10 ? value + 'T00:00:00Z' : value); }
  catch { return; }
}

export function matchingRow(data: unknown, entry: Record<string, unknown>) {
  if (!Array.isArray(data) || data.length !== 1 || !data[0] || typeof data[0] !== 'object') return;
  const row = data[0] as Record<string, unknown>;
  for (const [key, expected] of Object.entries(entry)) {
    if (!Object.hasOwn(row, key) || expected === undefined) return;
    const actual = row[key];
    if ((key.endsWith('_at') || key === 'trial_date') && expected !== null) {
      const instant = timestamp(expected);
      if (instant === undefined || timestamp(actual) !== instant) return;
      continue;
    }
    if (actual === expected) continue;
    // Accept the database's exact numeric text representation as well as JSON numbers.
    if ((key === 'amount' || key === 'projected_value') && typeof expected === 'number' && typeof actual === 'string' &&
        /^-?\d{1,10}(?:\.\d{1,2})?$/.test(actual) && Number(actual) === expected) continue;
    return;
  }
  return row;
}

// The caller owns one UUID for the life of a draft. An explicit retry can
// hit the primary key after a lost receipt. Never upsert or mint another ID.
export async function createVerified(
  client: Pick<typeof supabase, 'from'>, table: Table, entry: Entry,
): Promise<string> {
  if (!isRecordId(entry.id) || !isRecordId(entry.matter_id)) throw new Error('Check the entry and matter IDs.');
  const fields = Object.keys(entry).join(',');
  try {
    const { data, error } = await client.from(table).insert(entry).select(fields);
    const row = !error && matchingRow(data, entry);
    if (row) return row.id as string;
  } catch { /* The database may already have committed the entry. */ }
  try {
    const { data, error } = await client.from(table).select(fields)
      .eq('id', entry.id).eq('matter_id', entry.matter_id);
    const row = !error && matchingRow(data, entry);
    if (row) return row.id as string;
  } catch { /* Avoid surfacing backend errors containing private fields. */ }
  throw new Error('The saved entry could not be verified.');
}
