// Three-way merge model of the merge editor. The base text is cut into segments: stretches nobody
// touched, and changes (made by one side, by both alike, or clashing). Each change carries a decision
// that says which side's lines the Result takes. Pure data and functions, so the tests drive it directly.
import { diffLines, splitLines, type Hunk } from './line-diff.utils.ts'

export type MergeSide = 'ours' | 'theirs'
/** Who made a change: one side, both sides identically ('same'), or both differently ('conflict'). */
export type ChangeOrigin = MergeSide | 'same' | 'conflict'

export type StableSegment = { shape: 'stable'; lines: string[] }
export type ChangeSegment = {
  shape: 'change'
  origin: ChangeOrigin
  base: string[]
  ours: string[]
  theirs: string[]
}
export type Segment = StableSegment | ChangeSegment

/** What happened to one side of a change: waiting, used in the Result, skipped, or not applicable. */
export type Stance = 'open' | 'used' | 'skipped' | 'absent'
export type Decision = {
  ours: Stance
  theirs: Stance
  /** Sides in the order they were used, so both can be stacked. */
  used: MergeSide[]
  /** Lines typed over the segment by hand; they settle it for good. */
  typed: string[] | null
}
export type Merge = { segments: Segment[]; decisions: Decision[] }

const SIDES: readonly MergeSide[] = ['ours', 'theirs']

/** The lines a side holds for the base span [from, to) once its hunks inside that span are applied. */
const replay = (
  base: string[],
  side: string[],
  hunks: Hunk[],
  from: number,
  to: number,
): string[] => {
  const out: string[] = []
  let at = from
  for (const h of hunks) {
    out.push(...base.slice(at, h.aStart), ...side.slice(h.bStart, h.bEnd))
    at = h.aEnd
  }
  out.push(...base.slice(at, to))
  return out
}

/**
 * Cuts the base into segments. Hunks of the two sides that overlap or touch end up in one change,
 * the way git treats adjacent edits as a conflict.
 */
export const diffThreeWay = (base: string[], ours: string[], theirs: string[]): Segment[] => {
  const lines = { ours, theirs }
  const queue = { ours: diffLines(base, ours), theirs: diffLines(base, theirs) }
  const next = { ours: 0, theirs: 0 }
  const head = (side: MergeSide): Hunk | undefined => queue[side][next[side]]

  const segments: Segment[] = []
  let done = 0
  for (;;) {
    const starts = SIDES.map(head).flatMap((h) => (h ? [h.aStart] : []))
    if (!starts.length) break
    const from = Math.min(...starts)
    let to = from
    const taken: Record<MergeSide, Hunk[]> = { ours: [], theirs: [] }
    // Keep pulling hunks that begin inside (or at the edge of) the span until nothing more joins.
    for (let grew = true; grew;) {
      grew = false
      for (const side of SIDES) {
        const h = head(side)
        if (!h || h.aStart > to) continue
        taken[side].push(h)
        next[side]++
        to = Math.max(to, h.aEnd)
        grew = true
      }
    }
    if (from > done) segments.push({ shape: 'stable', lines: base.slice(done, from) })
    const mine = replay(base, lines.ours, taken.ours, from, to)
    const other = replay(base, lines.theirs, taken.theirs, from, to)
    const bothSides = taken.ours.length > 0 && taken.theirs.length > 0
    const origin: ChangeOrigin = !bothSides
      ? taken.ours.length > 0
        ? 'ours'
        : 'theirs'
      : mine.join('') === other.join('')
        ? 'same'
        : 'conflict'
    segments.push({
      shape: 'change',
      origin,
      base: base.slice(from, to),
      ours: mine,
      theirs: other,
    })
    done = to
  }
  if (done < base.length) segments.push({ shape: 'stable', lines: base.slice(done) })
  return segments
}

const freshDecision = (seg: Segment): Decision => {
  if (seg.shape === 'stable') return { ours: 'absent', theirs: 'absent', used: [], typed: null }
  switch (seg.origin) {
    case 'same':
      return { ours: 'used', theirs: 'skipped', used: ['ours'], typed: null }
    case 'ours':
      return { ours: 'open', theirs: 'absent', used: [], typed: null }
    case 'theirs':
      return { ours: 'absent', theirs: 'open', used: [], typed: null }
    default:
      return { ours: 'open', theirs: 'open', used: [], typed: null }
  }
}

export const startMerge = (segments: Segment[]): Merge => ({
  segments,
  decisions: segments.map(freshDecision),
})

/** Builds a merge straight from the three texts. */
export const mergeTexts = (base: string, ours: string, theirs: string): Merge =>
  startMerge(diffThreeWay(splitLines(base), splitLines(ours), splitLines(theirs)))

const settleSide = (m: Merge, i: number, side: MergeSide, to: 'used' | 'skipped'): void => {
  const d = m.decisions[i]
  if (!d || d.typed || d[side] !== 'open') return
  d[side] = to
  if (to === 'used') d.used.push(side)
}

export const useSide = (m: Merge, i: number, side: MergeSide): void =>
  settleSide(m, i, side, 'used')

export const skipSide = (m: Merge, i: number, side: MergeSide): void =>
  settleSide(m, i, side, 'skipped')

/** Text typed over a segment replaces whatever the decisions said. */
export const typeOver = (m: Merge, i: number, lines: string[]): void => {
  m.decisions[i].typed = lines
}

/** Uses every change that only one side made. */
export const useOneSided = (m: Merge): void => {
  m.segments.forEach((seg, i) => {
    if (seg.shape === 'change' && (seg.origin === 'ours' || seg.origin === 'theirs'))
      useSide(m, i, seg.origin)
  })
}

/** CRLF when any untouched or base line uses it, so lines stacked by a double take match the file. */
const lineBreakOf = (m: Merge): string => {
  const crlf = m.segments.some((seg) =>
    (seg.shape === 'stable' ? seg.lines : seg.base).some((line) => line.endsWith('\r\n')),
  )
  return crlf ? '\r\n' : '\n'
}

/** Gives a last line without terminator one, so whatever follows it starts on its own line. */
const terminateLast = (lines: string[], eol: string): string[] => {
  const tail = lines[lines.length - 1]
  return tail === undefined || tail.endsWith('\n') ? lines : [...lines.slice(0, -1), tail + eol]
}

/** The lines the Result currently holds for segment i. */
export const resultLines = (m: Merge, i: number): string[] => {
  const seg = m.segments[i]
  const d = m.decisions[i]
  if (d.typed) return d.typed
  if (seg.shape === 'stable') return seg.lines
  if (!d.used.length) return seg.base
  const eol = lineBreakOf(m)
  return d.used.flatMap((side, n) =>
    n === d.used.length - 1 ? seg[side] : terminateLast(seg[side], eol),
  )
}

/** A segment is settled once typed over, or when no side of it is still waiting. */
export const isSettled = (m: Merge, i: number): boolean => {
  const d = m.decisions[i]
  return d.typed !== null || (d.ours !== 'open' && d.theirs !== 'open')
}

/**
 * Open work: conflicts nobody decided on yet, and one-sided changes not applied. A conflict with one
 * side used already has an answer in the Result (the other side may still be stacked on), so it
 * does not count.
 */
export const remaining = (m: Merge): { conflicts: number; changes: number } => {
  const left = { conflicts: 0, changes: 0 }
  m.segments.forEach((seg, i) => {
    if (seg.shape !== 'change' || isSettled(m, i)) return
    if (seg.origin !== 'conflict') left.changes++
    else if (!m.decisions[i].used.length) left.conflicts++
  })
  return left
}

export const mergedText = (m: Merge): string =>
  m.segments.map((_, i) => resultLines(m, i).join('')).join('')

/** Indexes of changes still waiting for a decision, in file order. */
export const openSegments = (m: Merge): number[] =>
  m.segments.flatMap((seg, i) => (seg.shape === 'change' && !isSettled(m, i) ? [i] : []))

/** The open change after (step 1) or before (step -1) segment `from`, wrapping; -1 when none is open. */
export const seekOpen = (m: Merge, from: number, step: 1 | -1): number => {
  const open = openSegments(m)
  if (!open.length) return -1
  if (step > 0) return open.find((i) => i > from) ?? open[0]
  return [...open].reverse().find((i) => i < from) ?? open[open.length - 1]
}

/**
 * True when a line starts with the opening or closing git conflict marker. A lone "=======" is a
 * Markdown heading underline, so it is not enough; a half-deleted conflict still counts as unfinished.
 */
export const hasConflictMarkers = (text: string): boolean =>
  /^(?:<<<<<<<|>>>>>>>)(?: |\r?$)/m.test(text)
