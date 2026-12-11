// The quick-pick's model: which items match a query, the rows they make under their group headers,
// and where the highlight goes. No DOM, so it is tested on its own.
import type { IconName } from '#src/core/ui/icons.constants.ts'

export type QuickPickItem<T> = {
  label: string
  value: T
  group?: string
  icon?: IconName
  /** Short text after the label (ahead and behind counts). */
  description?: string
  /** Muted text on the right (the last commit's subject and date). */
  detail?: string
  /** Where the person is now (the checked-out branch): ticked, and highlighted first when it can be picked. */
  current?: boolean
  disabled?: boolean
  /** Tooltip of a disabled item. */
  why?: string
  /** Kept whatever the query, such as the actions at the top. */
  alwaysShow?: boolean
}

export type QuickPickRow<T> =
  { kind: 'group'; label: string } | { kind: 'item'; item: QuickPickItem<T> }

const termsOf = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean)

/** Items whose label holds every space-separated term of the query, ignoring case. */
export const filterItems = <T>(items: QuickPickItem<T>[], query: string): QuickPickItem<T>[] => {
  const terms = termsOf(query)
  if (terms.length === 0) return items
  return items.filter((item) => {
    if (item.alwaysShow) return true
    const label = item.label.toLowerCase()
    return terms.every((term) => label.includes(term))
  })
}

/** Rows in display order: each group (in first-seen order) under its header; ungrouped items have none. */
export const toRows = <T>(items: QuickPickItem<T>[]): QuickPickRow<T>[] => {
  const groups = new Map<string, QuickPickItem<T>[]>()
  for (const item of items) {
    const key = item.group ?? ''
    const members = groups.get(key)
    if (members) members.push(item)
    else groups.set(key, [item])
  }
  const rows: QuickPickRow<T>[] = []
  for (const [label, members] of groups) {
    if (label) rows.push({ kind: 'group', label })
    for (const item of members) rows.push({ kind: 'item', item })
  }
  return rows
}

const pickable = <T>(row: QuickPickRow<T> | undefined): boolean =>
  row?.kind === 'item' && !row.item.disabled

/** The next row that can be picked from `from` in direction `dir`, wrapping around; null when none. */
export const stepPickable = <T>(
  rows: QuickPickRow<T>[],
  from: number | null,
  dir: 1 | -1,
): number | null => {
  const n = rows.length
  let at = from ?? (dir === 1 ? -1 : n)
  for (let step = 0; step < n; step++) {
    at = (at + dir + n) % n
    if (pickable(rows[at])) return at
  }
  return null
}

/**
 * Where the highlight starts. Without a query: the current item when it can be picked. With one: the
 * first match below the always-shown actions, so Enter takes what was typed for.
 */
export const firstHighlight = <T>(rows: QuickPickRow<T>[], query: string): number | null => {
  const find = (test: (item: QuickPickItem<T>) => boolean): number =>
    rows.findIndex((row) => pickable(row) && row.kind === 'item' && test(row.item))
  const preferred = query.trim() ? find((item) => !item.alwaysShow) : find((item) => !!item.current)
  if (preferred >= 0) return preferred
  const first = find(() => true)
  return first >= 0 ? first : null
}
