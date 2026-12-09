// Turns the unified diff text git prints into the rows of the virtual diff view: one row per line
// with its old and new line numbers and, for a removed line paired with the line that replaced it,
// the stretch of text that differs.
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
/** A file section of the diff: the index of its first row and its path (the b side of the header). */
export type DiffFileStart = { at: number; path: string }
export type ParsedDiff = { rows: DiffRow[]; maxChars: number; files: DiffFileStart[] }
export type ParseOptions = { truncated?: boolean; binary?: BinarySizes | null; files?: boolean }

const ROW_LIMIT = 50_000
const NULL_DEVICE = '/dev/null'
const FILE_MARK = 'diff --git'
const BINARY_MARK = 'Binary files'

// Extended header lines git prints between "diff --git" and the first hunk.
const HEADER_PREFIXES = [
  'index ',
  '--- ',
  '+++ ',
  'new file mode',
  'deleted file mode',
  'similarity index',
  'dissimilarity index',
  'rename from',
  'rename to',
  'copy from',
  'copy to',
  'old mode',
  'new mode',
]
const isHeaderLine = (line: string): boolean => HEADER_PREFIXES.some((p) => line.startsWith(p))

const BINARY_NOTICE = /^Binary files (".*?"|\S+) and (".*?"|\S+) differ$/
const HUNK_HEAD = /^@@ -(?<from>\d+)(?:,\d+)? \+(?<to>\d+)(?:,\d+)? @@/

const binaryLabel = (name: string): string => {
  const suffix = /\.([a-z0-9]{1,8})"?$/i.exec(name)
  return suffix ? `Binary ${suffix[1].toUpperCase()} file` : 'Binary file'
}

const sizeDetail = (verdict: string, sizes: BinarySizes): string => {
  if (verdict === 'added') return formatSize(sizes.newSize)
  if (verdict === 'deleted') return formatSize(sizes.oldSize)
  const diff = sizes.newSize - sizes.oldSize
  const trail =
    diff === 0 ? ', same size' : ` (${diff > 0 ? '+' : '−'}${formatSize(Math.abs(diff))})`
  return `${formatSize(sizes.oldSize)} → ${formatSize(sizes.newSize)}${trail}`
}

/** Text for git's "Binary files a/x and b/y differ" line: the kind of file and how its size moved. */
export const binarySummary = (line: string, sizes: BinarySizes | null | undefined): string => {
  const parts = BINARY_NOTICE.exec(line)
  const [before, after] = parts ? [parts[1], parts[2]] : ['', '']
  const verdict = before === NULL_DEVICE ? 'added' : after === NULL_DEVICE ? 'deleted' : 'changed'
  const label = binaryLabel(verdict === 'deleted' ? before : after)
  return sizes ? `${label} ${verdict} · ${sizeDetail(verdict, sizes)}` : `${label} ${verdict}`
}

/** Length of the shared start of two diff lines, counting the leading -/+ sign as one. */
const sharedHead = (a: string, b: string): number => {
  let n = 1
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}

/** Length of the shared end, never reaching into the first `head` characters. */
const sharedTail = (a: string, b: string, head: number): number => {
  const room = Math.min(a.length, b.length) - head
  let n = 0
  while (n < room && a.at(-1 - n) === b.at(-1 - n)) n++
  return n
}

/** Marks what differs between a removed line and the line that replaced it. */
const markPair = (removed: DiffRow, added: DiffRow): void => {
  const head = sharedHead(removed.text, added.text)
  const tail = sharedTail(removed.text, added.text, head)
  const identical = removed.text.length === head + tail && added.text.length === head + tail
  // With hardly anything in common the whole line differs, and a mark would only add noise.
  if (head - 1 + tail < 3 || identical) return
  removed.mark = [head, removed.text.length - tail]
  added.mark = [head, added.text.length - tail]
}

/** Pairs every run of removed lines with the run of added lines right after it, line by line. */
const markReplacements = (rows: DiffRow[]): void => {
  let at = 0
  while (at < rows.length) {
    let addsFrom = at
    while (rows[addsFrom]?.kind === 'del') addsFrom++
    let addsTo = addsFrom
    while (rows[addsTo]?.kind === 'add') addsTo++
    const pairs = Math.min(addsFrom - at, addsTo - addsFrom)
    for (let k = 0; k < pairs; k++) markPair(rows[at + k], rows[addsFrom + k])
    at = Math.max(addsTo, at + 1)
  }
}

/** The file named by a "diff --git a/x b/y" line: the b side. */
const fileOfHeader = (line: string): string => {
  const at = line.indexOf(' b/')
  return at < 0 ? line.slice(FILE_MARK.length + 1) : line.slice(at + 3)
}

export const parseDiff = (text: string, opts: ParseOptions = {}): ParsedDiff => {
  if (!text.trim()) {
    const empty: DiffRow = { kind: 'info', text: 'No textual changes (mode change or empty file).' }
    return { rows: [empty], maxChars: 0, files: [] }
  }
  const rows: DiffRow[] = []
  const files: DiffFileStart[] = []
  const lines = (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n')
  let oldNo = 0
  let newNo = 0
  let widest = 0
  // The extended header ends at the first hunk. After that a removed line "-- x" prints as "--- x",
  // so header detection must stay off or real changes would vanish.
  let inHeader = true

  for (const src of lines) {
    if (rows.length >= ROW_LIMIT) {
      rows.push({ kind: 'info', text: 'Diff too long to show in full.' })
      break
    }
    if (src.startsWith(FILE_MARK)) {
      inHeader = true
      files.push({ at: rows.length, path: fileOfHeader(src) })
      if (opts.files) rows.push({ kind: 'file', text: fileOfHeader(src) })
      continue
    }
    if (inHeader && isHeaderLine(src)) continue
    if (src.startsWith(BINARY_MARK)) {
      rows.push({ kind: 'info', text: binarySummary(src, opts.binary) })
      continue
    }
    const hunk = HUNK_HEAD.exec(src)?.groups
    let row: DiffRow
    if (hunk) {
      inHeader = false
      oldNo = Number(hunk.from)
      newNo = Number(hunk.to)
      row = { kind: 'hunk', text: src }
    } else if (src.startsWith('+')) {
      row = { kind: 'add', text: src, new: newNo++ }
    } else if (src.startsWith('-')) {
      row = { kind: 'del', text: src, old: oldNo++ }
    } else if (src.startsWith('\\')) {
      row = { kind: 'note', text: src }
    } else if (inHeader) {
      continue
    } else {
      row = { kind: 'ctx', text: src, old: oldNo++, new: newNo++ }
    }
    rows.push(row)
    widest = Math.max(widest, src.length)
  }
  if (opts.truncated) {
    rows.push({ kind: 'info', text: 'Diff truncated: the file is too large to show in full.' })
  }
  markReplacements(rows)
  return { rows, maxChars: widest, files }
}

/** Added and removed line counts, for the diff header. */
export const diffStats = (rows: DiffRow[]): { add: number; del: number } => ({
  add: rows.filter((r) => r.kind === 'add').length,
  del: rows.filter((r) => r.kind === 'del').length,
})
