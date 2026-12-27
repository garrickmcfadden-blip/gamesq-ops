import { parseMoneyAmount } from './create-verified';
import { isOpenMatter } from './open-matter';
import type { Matter, MoneyItem } from './types';

export interface AmountRow {
  matter: Matter;
  payment?: MoneyItem;
  amount: ReturnType<typeof parseMoneyAmount>;
}

// Count known zeros. Exclude missing and invalid values, including when
// there isn't a single usable amount in the group.
export function summarizeAmounts(rows: AmountRow[]) {
  let cents = 0, recorded = 0;
  for (const { amount } of rows) {
    if (amount == null) continue;
    cents += Math.round(amount * 100);
    recorded++;
  }
  return { total: recorded ? cents / 100 : null, recorded, count: rows.length };
}

export function openProjections(matters: Matter[]): AmountRow[] {
  return matters.filter(isOpenMatter).map(matter => ({ matter, amount: parseMoneyAmount(matter.value) }));
}

// Payment statuses are free text. Keep every line for follow-up, without
// inferring receipts or deduplicating multiple entries on the same file.
export function paymentRows(matters: Matter[], money: MoneyItem[]) {
  const byId = new Map(matters.filter(m => !m.archived).map(m => [m.id, m]));
  const tracked: AmountRow[] = [], inactive: AmountRow[] = [];
  for (const payment of money) {
    const matter = byId.get(payment.matterId);
    if (!matter) continue;
    const rows = isOpenMatter(matter) ? tracked : inactive;
    rows.push({ matter, payment, amount: parseMoneyAmount(payment.amount) });
  }
  return { tracked, inactive };
}
