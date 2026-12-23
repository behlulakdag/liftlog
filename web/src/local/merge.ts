import { emptyTables, TABLE_NAMES, type Row, type Tables } from './schema'

/**
 * Joins two copies of the data. A row that exists in one copy is kept; when both have it, the later change wins,
 * and a deletion is a change like any other. The result does not depend on which copy comes first, so two
 * devices that exchange backups end up with the same data.
 */
export function mergeRows<T extends Row>(a: T[], b: T[]): T[] {
  const byId = new Map<T['id'], T>()
  for (const row of [...a, ...b]) {
    const existing = byId.get(row.id)
    if (!existing || isNewer(row, existing)) byId.set(row.id, row)
  }
  return [...byId.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
}

function isNewer(row: Row, existing: Row): boolean {
  if (row.updatedAt !== existing.updatedAt) return row.updatedAt > existing.updatedAt
  // Same instant: any fixed rule will do, as long as both devices pick the same row
  if (!!row.deleted !== !!existing.deleted) return !!row.deleted
  return JSON.stringify(row) > JSON.stringify(existing)
}

export function mergeTables(a: Tables, b: Partial<Tables>): Tables {
  const merged = emptyTables()
  for (const name of TABLE_NAMES) {
    ;(merged[name] as Row[]) = mergeRows(a[name] as Row[], (b[name] ?? []) as Row[])
  }
  return merged
}
