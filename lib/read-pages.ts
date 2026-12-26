// A successful first page can still be a partial view of the firm's workload.
// Callers must order by a stable, unique final column and request an exact count.
type Page<T> = { data: T[] | null; error: unknown; count: number | null };

export async function readPages<T>(load: (start: number, end: number) => PromiseLike<Page<T>>, key: (row: T) => string) {
  const rows: T[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  do {
    const { data, error, count } = await load(rows.length, rows.length + 499);
    if (error) throw error;
    if (!data || count == null || count < 0 || !Number.isSafeInteger(count) ||
        (total !== undefined && count !== total) || (!data.length && count > rows.length)) {
      throw new Error('Incomplete workspace data. Reload to verify the queue.');
    }
    total = count;
    for (const row of data) {
      const id = key(row);
      if (!id || seen.has(id)) throw new Error('Workspace changed during loading. Reload to verify the queue.');
      seen.add(id);
      rows.push(row);
    }
  } while (rows.length < total);
  if (total !== rows.length) throw new Error('Workspace row count changed during loading.');
  return rows;
}
