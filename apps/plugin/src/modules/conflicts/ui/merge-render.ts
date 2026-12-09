// HTML for the merge editor columns. Each segment is one cell per column, every cell of a segment has
// the same height in whole lines and nothing wraps, so the columns line up without measuring the DOM.
import { esc } from '../../../core/ui/format.utils.ts'
import { isSettled, resultLines, type Merge, type MergeSide, type Stance } from './merge-model.ts'

/** Pixel height of one line in every column. */
export const MERGE_LH = 20

/** A line without its terminator, the form every column shows and colours. */
export const withoutBreak = (line: string): string => line.replace(/\r?\n$/, '')

/** HTML of each line of one segment in one column (tokens already wrapped), from the colour pass. */
export type SegmentColors = (segment: number) => string[]

/** "from", "from+1", ... one per line, joined by newlines. */
const numberRun = (from: number, count: number): string => {
  let text = ''
  for (let k = 0; k < count; k++) text += (k ? '\n' : '') + (from + k)
  return text
}

const el = (tag: string, attrs: Record<string, string | number>, inner: string): string => {
  const list = Object.entries(attrs).map(([name, value]) => `${name}="${value}"`)
  return `<${tag} ${list.join(' ')}>${inner}</${tag}>`
}

export const linesOfSide = (m: Merge, i: number, side: MergeSide): string[] => {
  const seg = m.segments[i]
  return seg.shape === 'stable' ? seg.lines : seg[side]
}

/** Lines segment i occupies in every column: the tallest of its two sides and the Result. */
export const regionLines = (m: Merge, i: number): number =>
  Math.max(
    1,
    linesOfSide(m, i, 'ours').length,
    linesOfSide(m, i, 'theirs').length,
    resultLines(m, i).length,
  )

/** Classes every cell of segment i shares: what kind it is, and whether it is decided. */
export const regionClass = (m: Merge, i: number): string => {
  const seg = m.segments[i]
  if (seg.shape === 'stable') return 'is-eq'
  return `is-chunk k-${seg.origin}${isSettled(m, i) ? ' is-resolved' : ''}`
}

const STANCE_CLASS: Record<Stance, string> = {
  open: 's-pending',
  used: 's-taken',
  skipped: 's-ignored',
  absent: 's-none',
}

const sideClass = (m: Merge, i: number, side: MergeSide): string => {
  const { typed, ...stances } = m.decisions[i]
  const stance = stances[side]
  if (stance === 'absent') return STANCE_CLASS.absent
  return typed ? 's-done' : STANCE_CLASS[stance]
}

const cell = (cls: string, i: number, inner: string, m: Merge): string =>
  el(
    'div',
    {
      class: `p-merge_cell ${cls}`,
      'data-i': i,
      style: `height:${regionLines(m, i) * MERGE_LH}px`,
    },
    inner,
  )

/** Line number a side's segment i starts at. */
export const sideStart = (m: Merge, i: number, side: MergeSide): number => {
  let first = 1
  for (let k = 0; k < i; k++) first += linesOfSide(m, k, side).length
  return first
}

/** One cell of a side column; `coloured` (one HTML string per line) replaces the plain text. */
export const sideCellHtml = (
  m: Merge,
  i: number,
  side: MergeSide,
  start = sideStart(m, i, side),
  coloured?: string[],
): string => {
  const lines = linesOfSide(m, i, side)
  const numbers = el('pre', { class: 'p-merge_no' }, numberRun(start, lines.length))
  const shown = coloured ? coloured.join('\n') : esc(lines.map(withoutBreak).join('\n'))
  const text = el('pre', { class: 'p-merge_tx' }, shown)
  return cell(`${regionClass(m, i)} ${sideClass(m, i, side)}`, i, numbers + text, m)
}

export const sideColumnHtml = (m: Merge, side: MergeSide, colors?: SegmentColors): string => {
  let first = 1
  const cells: string[] = []
  m.segments.forEach((_, i) => {
    cells.push(sideCellHtml(m, i, side, first, colors?.(i)))
    first += linesOfSide(m, i, side).length
  })
  return cells.join('')
}

/**
 * Result cells are editable and hold their lines plus one sentinel newline, so a final blank line stays
 * visible (a browser drops a single trailing one); readResultCell removes exactly that sentinel.
 */
export const resultCellText = (m: Merge, i: number): string => {
  const rows = resultLines(m, i).map(withoutBreak)
  return rows.length ? rows.join('\n') + '\n' : ''
}

/**
 * A Result cell. Colours are painted only here, when the cell is built: the browser edits the cell in
 * place afterwards (see the editor), so what is typed stays uncoloured until the cell is built again.
 */
export const resultCellHtml = (m: Merge, i: number, coloured?: string[]): string => {
  const body = coloured?.length ? coloured.join('\n') + '\n' : esc(resultCellText(m, i))
  const gutter = el('pre', { class: 'p-merge_no' }, '')
  const editable = el(
    'div',
    {
      class: 'p-merge_res',
      contenteditable: 'plaintext-only',
      spellcheck: 'false',
      'data-i': i,
    },
    body,
  )
  return cell(regionClass(m, i), i, gutter + editable, m)
}

export const resultColumnHtml = (m: Merge, colors?: SegmentColors): string =>
  m.segments.map((_, i) => resultCellHtml(m, i, colors?.(i))).join('')

/** Take and ignore buttons for a segment whose change on that side is still waiting for a decision. */
const gutterButtons = (m: Merge, i: number, side: MergeSide): string => {
  const d = m.decisions[i]
  if (m.segments[i].shape === 'stable' || d.typed || d[side] !== 'open') return ''
  const yours = side === 'ours'
  const take = el(
    'button',
    {
      class: 'p-merge_take',
      'data-take': side,
      'data-i': i,
      title: yours ? 'Take yours' : 'Take theirs',
    },
    yours ? '»' : '«',
  )
  const skip = el(
    'button',
    { class: 'p-merge_ign', 'data-ign': side, 'data-i': i, title: 'Ignore this change' },
    '×',
  )
  return yours ? take + skip : skip + take
}

export const gutterCellHtml = (m: Merge, i: number, side: MergeSide): string =>
  cell(regionClass(m, i), i, gutterButtons(m, i, side), m)

export const gutterColumnHtml = (m: Merge, side: MergeSide): string =>
  m.segments.map((_, i) => gutterCellHtml(m, i, side)).join('')

/** The line-number text of every Result cell, counting on through the segments. */
export const resultNumbers = (m: Merge): string[] => {
  let first = 1
  return m.segments.map((_, i) => {
    const count = resultLines(m, i).length
    const run = numberRun(first, count)
    first += count
    return run
  })
}

/** The Result lines typed into cell i, given the file's line ending and without the sentinel newline. */
export const readResultCell = (m: Merge, i: number, text: string, eol: string): string[] => {
  const typed = text.replace(/\n$/, '')
  if (typed === '') return []
  const rows = typed.split('\n')
  // The file's last line may have no newline; typing at that spot keeps it that way.
  const before = resultLines(m, i)
  const lastOne = before.at(-1)
  const keepsOpenEnd =
    i === m.segments.length - 1 && lastOne !== undefined && !lastOne.endsWith('\n')
  return rows.map((row, k) => (keepsOpenEnd && k === rows.length - 1 ? row : row + eol))
}
