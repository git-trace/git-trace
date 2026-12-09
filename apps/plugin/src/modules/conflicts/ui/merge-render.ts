// HTML of the merge editor columns. Every region is one cell per column, all cells of a region share a
// height of whole lines and nothing wraps, so the columns line up without measuring the DOM.
import { esc } from '../../../core/ui/format.utils.ts'
import { chunkText, isResolved, type Merge, type MergeSide } from './merge-model.ts'

/** Height of one line in every column. */
export const MERGE_LH = 20

const stripEol = (l: string): string => l.replace(/\r?\n$/, '')
const numbers = (start: number, count: number): string =>
  Array.from({ length: count }, (_, k) => start + k).join('\n')

/** Lines region i takes in every column: the longest of its sides and its Result. */
export const regionLines = (m: Merge, i: number): number => {
  const r = m.regions[i]
  const res = chunkText(m, i).length
  return r.type === 'equal'
    ? Math.max(r.lines.length, res, 1)
    : Math.max(r.ours.length, r.theirs.length, res, 1)
}

const sideLinesOf = (m: Merge, i: number, side: MergeSide): string[] => {
  const r = m.regions[i]
  return r.type === 'equal' ? r.lines : r[side]
}

/** Classes shared by the cells of region i: its kind, and whether it is decided. */
export const regionClass = (m: Merge, i: number): string => {
  const r = m.regions[i]
  if (r.type === 'equal') return 'is-eq'
  return `is-chunk k-${r.kind}${isResolved(m, i) ? ' is-resolved' : ''}`
}

const sideState = (m: Merge, i: number, side: MergeSide): string => {
  const s = m.state[i]
  if (m.regions[i].type === 'equal' || s[side] === 'none') return 's-none'
  return s.manual ? 's-done' : `s-${s[side]}`
}

const cell = (cls: string, i: number, h: number, inner: string): string =>
  `<div class="p-merge_cell ${cls}" data-i="${i}" style="height:${h * MERGE_LH}px">${inner}</div>`

/** First line number of region i on a side. */
export const sideStart = (m: Merge, i: number, side: MergeSide): number => {
  let n = 1
  for (let k = 0; k < i; k++) n += sideLinesOf(m, k, side).length
  return n
}

export const sideCellHtml = (
  m: Merge,
  i: number,
  side: MergeSide,
  start = sideStart(m, i, side),
): string => {
  const lines = sideLinesOf(m, i, side)
  return cell(
    `${regionClass(m, i)} ${sideState(m, i, side)}`,
    i,
    regionLines(m, i),
    `<pre class="p-merge_no">${numbers(start, lines.length)}</pre><pre class="p-merge_tx">${esc(lines.map(stripEol).join('\n'))}</pre>`,
  )
}

export const sideColumnHtml = (m: Merge, side: MergeSide): string => {
  let n = 1
  return m.regions
    .map((_, i) => {
      const html = sideCellHtml(m, i, side, n)
      n += sideLinesOf(m, i, side).length
      return html
    })
    .join('')
}

/**
 * Result cells are editable. A cell holds its lines plus one sentinel newline, so a last blank line
 * still shows (the browser drops a single trailing one); readResultCell strips exactly that sentinel.
 */
export const resultCellText = (m: Merge, i: number): string => {
  const shown = chunkText(m, i).map(stripEol)
  return shown.length ? shown.join('\n') + '\n' : ''
}

export const resultCellHtml = (m: Merge, i: number): string =>
  cell(
    regionClass(m, i),
    i,
    regionLines(m, i),
    `<pre class="p-merge_no"></pre><div class="p-merge_res" contenteditable="plaintext-only" spellcheck="false" data-i="${i}">${esc(resultCellText(m, i))}</div>`,
  )

export const resultColumnHtml = (m: Merge): string =>
  m.regions.map((_, i) => resultCellHtml(m, i)).join('')

/** The » × (left) or « × (right) buttons of a region whose change on that side waits for a decision. */
const gutterButtons = (m: Merge, i: number, side: MergeSide): string => {
  const s = m.state[i]
  if (m.regions[i].type === 'equal' || s.manual || s[side] !== 'pending') return ''
  const arrow = side === 'ours' ? '»' : '«'
  const take = `<button class="p-merge_take" data-take="${side}" data-i="${i}" title="Take ${side === 'ours' ? 'yours' : 'theirs'}">${arrow}</button>`
  const ign = `<button class="p-merge_ign" data-ign="${side}" data-i="${i}" title="Ignore this change">×</button>`
  return side === 'ours' ? take + ign : ign + take
}

export const gutterCellHtml = (m: Merge, i: number, side: MergeSide): string =>
  cell(regionClass(m, i), i, regionLines(m, i), gutterButtons(m, i, side))

export const gutterColumnHtml = (m: Merge, side: MergeSide): string =>
  m.regions.map((_, i) => gutterCellHtml(m, i, side)).join('')

/** Line numbers of every Result cell, counted through the regions. */
export const resultNumbers = (m: Merge): string[] => {
  let n = 1
  return m.regions.map((_, i) => {
    const count = chunkText(m, i).length
    const text = numbers(n, count)
    n += count
    return text
  })
}

/** The Result lines a person typed into cell i, with the file's line endings. */
export const readResultCell = (m: Merge, i: number, text: string, eol: string): string[] => {
  const body = text.endsWith('\n') ? text.slice(0, -1) : text
  const last = i === m.regions.length - 1
  const prev = chunkText(m, i)
  const endsWithEol = !last || !prev.length || /\n$/.test(prev[prev.length - 1])
  const parts = body === '' ? [] : body.split('\n')
  return parts.map((p, k) => (k < parts.length - 1 || endsWithEol ? p + eol : p))
}
