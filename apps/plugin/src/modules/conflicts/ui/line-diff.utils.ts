// Line diff for the merge editor. Lines keep their terminators, so a CRLF file, or one whose last line
// has no newline, survives a round trip. The matcher is anchor based (histogram style): it picks the
// rarest line the two sides share, grows a run of equal lines around it and recurses on both sides.
// Cost stays near n log n for real files, and a file where every line changed is a single pass.

export type Hunk = { aStart: number; aEnd: number; bStart: number; bEnd: number }

/** Splits text into lines that keep their terminator; joining the result gives the same text back. */
export const splitLines = (text: string): string[] => {
  const lines: string[] = []
  let from = 0
  while (from < text.length) {
    const newline = text.indexOf('\n', from)
    const to = newline < 0 ? text.length : newline + 1
    lines.push(text.slice(from, to))
    from = to
  }
  return lines
}

/** A line that shows up more often than this inside the searched part of `a` is too common to anchor on. */
const MAX_ANCHOR_OCCURRENCES = 256

/** Index of the first element of the sorted list that is >= target. */
const firstAtLeast = (sorted: number[], target: number): number => {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] < target) lo = mid + 1
    else hi = mid
  }
  return lo
}

type Window = { aLo: number; aHi: number; bLo: number; bHi: number }

/**
 * Finds the best matching pair inside the window: among lines present on both sides, the one with the
 * fewest candidates in `a`; ties go to the line nearest the middle of the window so the recursion
 * stays shallow. When a line has several candidates, the one at the matching relative position wins.
 */
const findAnchor = (
  A: Int32Array,
  B: Int32Array,
  spots: Map<number, number[]>,
  w: Window,
): [number, number] | null => {
  const middle = (w.bLo + w.bHi - 1) / 2
  const slope = (w.aHi - w.aLo) / (w.bHi - w.bLo)
  let best: [number, number] | null = null
  let bestCount = Infinity
  let bestOffset = Infinity
  for (let j = w.bLo; j < w.bHi; j++) {
    const list = spots.get(B[j])
    if (!list) continue
    const first = firstAtLeast(list, w.aLo)
    const count = firstAtLeast(list, w.aHi) - first
    if (count === 0 || count > MAX_ANCHOR_OCCURRENCES) continue
    const offset = Math.abs(j - middle)
    if (count > bestCount || (count === bestCount && offset >= bestOffset)) continue
    const wanted = w.aLo + (j - w.bLo) * slope
    let pick = list[first]
    for (let k = first + 1; k < first + count; k++) {
      if (Math.abs(list[k] - wanted) < Math.abs(pick - wanted)) pick = list[k]
    }
    best = [pick, j]
    bestCount = count
    bestOffset = offset
  }
  return best
}

/** Matched (aIndex, bIndex) pairs inside the window, increasing in both coordinates. */
const matchWindow = (A: Int32Array, B: Int32Array, root: Window): [number, number][] => {
  const spots = new Map<number, number[]>()
  for (let i = root.aLo; i < root.aHi; i++) {
    const list = spots.get(A[i])
    if (list) list.push(i)
    else spots.set(A[i], [i])
  }
  const pairs: [number, number][] = []
  const todo: Window[] = [root]
  for (let w = todo.pop(); w; w = todo.pop()) {
    if (w.aLo >= w.aHi || w.bLo >= w.bHi) continue
    const anchor = findAnchor(A, B, spots, w)
    if (!anchor) continue
    let [a0, b0] = anchor
    let a1 = a0 + 1
    let b1 = b0 + 1
    while (a0 > w.aLo && b0 > w.bLo && A[a0 - 1] === B[b0 - 1]) {
      a0--
      b0--
    }
    while (a1 < w.aHi && b1 < w.bHi && A[a1] === B[b1]) {
      a1++
      b1++
    }
    for (let n = 0; n < a1 - a0; n++) pairs.push([a0 + n, b0 + n])
    todo.push(
      { aLo: w.aLo, aHi: a0, bLo: w.bLo, bHi: b0 },
      { aLo: a1, aHi: w.aHi, bLo: b1, bHi: w.bHi },
    )
  }
  return pairs.sort((p, q) => p[0] - q[0])
}

/** Changed ranges between `a` and `b` as half-open hunks, in order. */
export const diffLines = (a: string[], b: string[]): Hunk[] => {
  // Equal lines at both ends are free, and most merges touch a small part of a file.
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail++
  }
  const aStop = a.length - tail
  const bStop = b.length - tail

  // Lines become small integers so comparing them is cheap.
  const interned = new Map<string, number>()
  const intern = (line: string): number => {
    let id = interned.get(line)
    if (id === undefined) {
      id = interned.size
      interned.set(line, id)
    }
    return id
  }
  const A = Int32Array.from(a, intern)
  const B = Int32Array.from(b, intern)

  const matches = matchWindow(A, B, { aLo: head, aHi: aStop, bLo: head, bHi: bStop })
  const hunks: Hunk[] = []
  let aAt = head
  let bAt = head
  for (const [ai, bi] of [...matches, [aStop, bStop]]) {
    if (ai > aAt || bi > bAt) hunks.push({ aStart: aAt, aEnd: ai, bStart: bAt, bEnd: bi })
    aAt = ai + 1
    bAt = bi + 1
  }
  return hunks
}
