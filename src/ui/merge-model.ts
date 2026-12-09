// Three-way merge model for the merge editor: aligns base, yours and theirs into regions and tracks
// how each conflicting or one-sided chunk is resolved. Pure, so the tests drive it directly.
import { diffLines, splitLines } from './line-diff.utils.ts'

export { diffLines, splitLines }

export type MergeSide = 'ours' | 'theirs'
export type ChunkKind = MergeSide | 'same' | 'conflict'
export type EqualRegion = { type: 'equal'; lines: string[] }
export type ChunkRegion = {
  type: 'chunk'
  kind: ChunkKind
  base: string[]
  ours: string[]
  theirs: string[]
}
export type Region = EqualRegion | ChunkRegion
export type SideState = 'pending' | 'taken' | 'ignored' | 'none'
export type RegionState = {
  ours: SideState
  theirs: SideState
  order: MergeSide[]
  manual: string[] | null
}
export type Merge = { regions: Region[]; state: RegionState[] }

export const buildRegions = (base: string, ours: string, theirs: string): Region[] => {
  const B = splitLines(base)
  const sides = { ours: splitLines(ours), theirs: splitLines(theirs) }
  const hunks = [
    ...diffLines(B, sides.ours).map((h) => ({ ...h, side: 'ours' as const })),
    ...diffLines(B, sides.theirs).map((h) => ({ ...h, side: 'theirs' as const })),
  ].sort((p, q) => p.aStart - q.aStart || p.aEnd - q.aEnd)

  const regions: Region[] = []
  let pos = 0
  for (let i = 0; i < hunks.length;) {
    const gs = hunks[i].aStart
    let ge = hunks[i].aEnd
    const group = [hunks[i++]]
    // Hunks that overlap or touch (from the other side) belong to the same chunk.
    while (i < hunks.length && hunks[i].aStart <= ge) {
      ge = Math.max(ge, hunks[i].aEnd)
      group.push(hunks[i++])
    }
    if (gs > pos) regions.push({ type: 'equal', lines: B.slice(pos, gs) })
    const sideLines = (side: MergeSide): string[] => {
      const out: string[] = []
      let p = gs
      for (const h of group) {
        if (h.side !== side) continue
        out.push(...B.slice(p, h.aStart), ...sides[side].slice(h.bStart, h.bEnd))
        p = h.aEnd
      }
      out.push(...B.slice(p, ge))
      return out
    }
    const o = sideLines('ours')
    const t = sideLines('theirs')
    const hasO = group.some((h) => h.side === 'ours')
    const hasT = group.some((h) => h.side === 'theirs')
    const kind: ChunkKind =
      hasO && hasT ? (o.join('') === t.join('') ? 'same' : 'conflict') : hasO ? 'ours' : 'theirs'
    regions.push({ type: 'chunk', kind, base: B.slice(gs, ge), ours: o, theirs: t })
    pos = ge
  }
  if (pos < B.length) regions.push({ type: 'equal', lines: B.slice(pos) })
  return regions
}

export const createMerge = (regions: Region[]): Merge => ({
  regions,
  state: regions.map((r): RegionState => {
    if (r.type === 'equal') return { ours: 'none', theirs: 'none', order: [], manual: null }
    if (r.kind === 'same')
      return { ours: 'taken', theirs: 'ignored', order: ['ours'], manual: null }
    return {
      ours: r.kind === 'theirs' ? 'none' : 'pending',
      theirs: r.kind === 'ours' ? 'none' : 'pending',
      order: [],
      manual: null,
    }
  }),
})

export const take = (m: Merge, i: number, side: MergeSide): void => {
  const s = m.state[i]
  if (!s || s.manual || s[side] !== 'pending') return
  s[side] = 'taken'
  s.order.push(side)
}

export const ignore = (m: Merge, i: number, side: MergeSide): void => {
  const s = m.state[i]
  if (!s || s.manual || s[side] !== 'pending') return
  s[side] = 'ignored'
}

/** Text the user typed over a region; resolves a chunk. */
export const setManual = (m: Merge, i: number, lines: string[]): void => {
  m.state[i].manual = lines
}

/** Takes every change made on only one side. */
export const applyNonConflicting = (m: Merge): void => {
  m.regions.forEach((r, i) => {
    if (r.type === 'chunk' && (r.kind === 'ours' || r.kind === 'theirs')) take(m, i, r.kind)
  })
}

/** CRLF when any line of the merge uses it, so lines joined by a take match the file. */
const eolOf = (m: Merge): string =>
  m.regions.some((r) => (r.type === 'equal' ? r.lines : r.base).some((l) => l.endsWith('\r\n')))
    ? '\r\n'
    : '\n'

/** Current Result lines of a region. */
export const chunkText = (m: Merge, i: number): string[] => {
  const r = m.regions[i]
  const s = m.state[i]
  if (s.manual) return s.manual
  if (r.type === 'equal') return r.lines
  if (!s.order.length) return r.base
  // Taking both sides: a side that ends without a newline (the file's last line) would run into the next.
  return s.order.flatMap((side, k) => {
    const lines = r[side]
    const last = lines.at(-1)
    if (k === s.order.length - 1 || last === undefined || last.endsWith('\n')) return lines
    return [...lines.slice(0, -1), last + eolOf(m)]
  })
}

export const isResolved = (m: Merge, i: number): boolean => {
  const s = m.state[i]
  return !!s.manual || (s.ours !== 'pending' && s.theirs !== 'pending')
}

/**
 * Conflicts nobody has decided yet, and unresolved one-sided changes. A conflict where one side was
 * taken counts as decided: the other side can still be appended, but the Result already has an answer.
 */
export const counts = (m: Merge): { conflicts: number; changes: number } => {
  let conflicts = 0
  let changes = 0
  m.regions.forEach((r, i) => {
    if (r.type !== 'chunk' || isResolved(m, i)) return
    if (r.kind !== 'conflict') changes++
    else if (m.state[i].ours !== 'taken' && m.state[i].theirs !== 'taken') conflicts++
  })
  return { conflicts, changes }
}

export const resultText = (m: Merge): string =>
  m.regions.map((_, i) => chunkText(m, i).join('')).join('')

/** Indexes of chunks still waiting for a decision, in file order. */
export const openChunks = (m: Merge): number[] =>
  m.regions.flatMap((r, i) => (r.type === 'chunk' && !isResolved(m, i) ? [i] : []))

/** The open chunk after (dir 1) or before (dir -1) a region, wrapping around; -1 when none is open. */
export const nextOpen = (m: Merge, from: number, dir: 1 | -1): number => {
  const open = openChunks(m)
  if (!open.length) return -1
  if (dir > 0) return open.find((i) => i > from) ?? open[0]
  return [...open].reverse().find((i) => i < from) ?? open[open.length - 1]
}

/** True when text still has a git conflict marker at the start of a line. */
export const hasConflictMarkers = (text: string): boolean =>
  // "=======" alone is a Markdown heading underline, so only the opening and closing markers count.
  // Either one is enough: a conflict whose other half was deleted by hand is still unfinished.
  /^(?:<{7}|>{7})(?: |\r?$)/m.test(text)
