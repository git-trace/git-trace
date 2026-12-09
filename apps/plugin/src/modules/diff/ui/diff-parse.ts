// Turns unified diff text from git into rows for the virtual diff view: one row per line, with old and
// new line numbers and, for a changed line paired with its replacement, the span that differs.
import type { BinarySizes } from '#src/modules/diff/diff.types.ts'
import { formatSize } from '../../../core/ui/format.utils.ts'

export type DiffRowKind = 'file' | 'hunk' | 'add' | 'del' | 'ctx' | 'note' | 'info'
export type DiffRow = {
  kind: DiffRowKind
  text: string
  old?: number
  new?: number
  /** Changed span [start, end) of text, for a line paired with its counterpart. */
  mark?: [number, number]
}
export type ParsedDiff = { rows: DiffRow[]; maxChars: number }

const MAX_ROWS = 50_000
const HEADER =
  /^(index |--- |\+\+\+ |new file mode|deleted file mode|similarity index|dissimilarity index|rename from|rename to|copy from|copy to|old mode|new mode)/

/** One line for git's "Binary files a/x and b/y differ": what kind of file, and how its size changed. */
export const binarySummary = (line: string, sizes: BinarySizes | null | undefined): string => {
  const m = /^Binary files (\S+|".*?") and (\S+|".*?") differ$/.exec(line)
  const added = m?.[1] === '/dev/null'
  const deleted = m?.[2] === '/dev/null'
  const name = (deleted ? m?.[1] : m?.[2]) ?? ''
  const ext = /\.([A-Za-z0-9]{1,8})"?$/.exec(name)?.[1]
  const kind = ext ? `Binary ${ext.toUpperCase()} file` : 'Binary file'
  if (!sizes) return `${kind} ${added ? 'added' : deleted ? 'deleted' : 'changed'}`
  if (added) return `${kind} added · ${formatSize(sizes.newSize)}`
  if (deleted) return `${kind} deleted · ${formatSize(sizes.oldSize)}`
  const delta = sizes.newSize - sizes.oldSize
  const change = delta ? ` (${delta > 0 ? '+' : '−'}${formatSize(Math.abs(delta))})` : ', same size'
  return `${kind} changed · ${formatSize(sizes.oldSize)} → ${formatSize(sizes.newSize)}${change}`
}

/** Marks what changed between a removed line and the line that replaced it: the span between their common ends. */
const markPair = (del: DiffRow, add: DiffRow): void => {
  const a = del.text
  const b = add.text
  let pre = 1 // both start with their -/+ sign
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++
  let suf = 0
  while (
    suf < a.length - pre &&
    suf < b.length - pre &&
    a[a.length - 1 - suf] === b[b.length - 1 - suf]
  )
    suf++
  // Lines that share almost nothing read better without a mark.
  const common = pre - 1 + suf
  if (common < 3 || (a.length === pre + suf && b.length === pre + suf)) return
  del.mark = [pre, a.length - suf]
  add.mark = [pre, b.length - suf]
}

/** Pairs each run of removed lines with the added lines right after it, line by line. */
const markRuns = (rows: DiffRow[]): void => {
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind !== 'del') {
      i++
      continue
    }
    const delStart = i
    while (i < rows.length && rows[i].kind === 'del') i++
    const addStart = i
    while (i < rows.length && rows[i].kind === 'add') i++
    const n = Math.min(addStart - delStart, i - addStart)
    for (let k = 0; k < n; k++) markPair(rows[delStart + k], rows[addStart + k])
  }
}

export const parseDiff = (
  text: string,
  opts: { truncated?: boolean; binary?: BinarySizes | null; files?: boolean } = {},
): ParsedDiff => {
  const rows: DiffRow[] = []
  if (!text.trim())
    return {
      rows: [{ kind: 'info', text: 'No textual changes (mode change or empty file).' }],
      maxChars: 0,
    }
  let oldN = 0
  let newN = 0
  let maxChars = 0
  // Header lines only appear between "diff --git" and the first hunk. Inside a hunk a removed "-- x"
  // reads as "--- x", so matching headers there would hide real changes.
  let inHeader = true
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  for (const line of lines) {
    if (rows.length >= MAX_ROWS) {
      rows.push({ kind: 'info', text: 'Diff too long to show in full.' })
      break
    }
    if (line.startsWith('diff --git')) {
      inHeader = true
      if (opts.files)
        rows.push({ kind: 'file', text: / b\/(.*)$/.exec(line)?.[1] ?? line.slice(11) })
      continue
    }
    if (inHeader && HEADER.test(line)) continue
    if (line.startsWith('Binary files')) {
      rows.push({ kind: 'info', text: binarySummary(line, opts.binary) })
      continue
    }
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (hunk) {
      inHeader = false
      oldN = Number(hunk[1])
      newN = Number(hunk[2])
      rows.push({ kind: 'hunk', text: line })
    } else if (line.startsWith('+')) rows.push({ kind: 'add', text: line, new: newN++ })
    else if (line.startsWith('-')) rows.push({ kind: 'del', text: line, old: oldN++ })
    else if (line.startsWith('\\')) rows.push({ kind: 'note', text: line })
    else if (!inHeader) rows.push({ kind: 'ctx', text: line, old: oldN++, new: newN++ })
    else continue
    if (line.length > maxChars) maxChars = line.length
  }
  if (opts.truncated)
    rows.push({ kind: 'info', text: 'Diff truncated: the file is too large to show in full.' })
  markRuns(rows)
  return { rows, maxChars }
}

/** Added and removed line counts, for the diff header. */
export const diffStats = (rows: DiffRow[]): { add: number; del: number } => {
  let add = 0
  let del = 0
  for (const r of rows) {
    if (r.kind === 'add') add++
    else if (r.kind === 'del') del++
  }
  return { add, del }
}
