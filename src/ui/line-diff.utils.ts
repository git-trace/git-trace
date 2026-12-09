// Line diff for the merge editor: Myers O(ND) in linear space, on lines that keep their terminators.

export type Hunk = { aStart: number; aEnd: number; bStart: number; bEnd: number }

/**
 * Splits text into lines that keep their terminators, so joining them gives the exact bytes back
 * (CRLF, and a last line without a newline, survive).
 */
export const splitLines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? []

/**
 * Myers O(ND) line diff in linear space. Returns the changed ranges as half-open hunks.
 */
export const diffLines = (a: string[], b: string[]): Hunk[] => {
  // Trim the common prefix and suffix: cheap, and most merges touch a small part of a file.
  let pre = 0
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++
  let suf = 0
  while (
    suf < a.length - pre &&
    suf < b.length - pre &&
    a[a.length - 1 - suf] === b[b.length - 1 - suf]
  )
    suf++
  const A = a.slice(pre, a.length - suf)
  const B = b.slice(pre, b.length - suf)
  const matches = myersMatches(A, B)
  const hunks: Hunk[] = []
  let x = 0
  let y = 0
  for (const [mx, my] of [...matches, [A.length, B.length] as const]) {
    if (mx > x || my > y)
      hunks.push({ aStart: x + pre, aEnd: mx + pre, bStart: y + pre, bEnd: my + pre })
    x = mx + 1
    y = my + 1
  }
  return hunks
}

/** Diagonal steps the diff may take before it gives up on finer matches and reports a range as changed. */
export const DIFF_BUDGET = 30_000_000

/**
 * Matched index pairs, in order. Bisects on the middle of the edit path (as diff-match-patch does), so
 * memory is O(N+M) rather than the O(D²) of keeping a trace: a file whose every line changed (CRLF against
 * LF) no longer needs gigabytes.
 */
export const myersMatches = (
  a: string[],
  b: string[],
  budget = DIFF_BUDGET,
): [number, number][] => {
  if (!a.length || !b.length) return []
  // Lines as small integers: comparisons get cheap, and no common line at all is spotted up front.
  const ids = new Map<string, number>()
  const idOf = (l: string): number => ids.get(l) ?? (ids.set(l, ids.size), ids.size - 1)
  const A = Int32Array.from(a, idOf)
  const known = ids.size
  const B = Int32Array.from(b, idOf)
  if (!B.some((id) => id < known)) return []
  const out: [number, number][] = []
  let steps = 0

  const solve = (aLo: number, aHi: number, bLo: number, bHi: number): void => {
    while (aLo < aHi && bLo < bHi && A[aLo] === B[bLo]) out.push([aLo++, bLo++])
    let tail = 0
    while (aLo < aHi - tail && bLo < bHi - tail && A[aHi - 1 - tail] === B[bHi - 1 - tail]) tail++
    const split =
      aLo < aHi - tail && bLo < bHi - tail && steps < budget
        ? bisect(aLo, aHi - tail, bLo, bHi - tail)
        : null
    if (split) {
      solve(aLo, split[0], bLo, split[1])
      solve(split[0], aHi - tail, split[1], bHi - tail)
    }
    for (let i = tail; i > 0; i--) out.push([aHi - i, bHi - i])
  }

  /**
   * The point where the forward and backward searches meet, or null when nothing in the range matches.
   */
  const bisect = (aLo: number, aHi: number, bLo: number, bHi: number): [number, number] | null => {
    const n = aHi - aLo
    const m = bHi - bLo
    const maxD = Math.ceil((n + m) / 2)
    const off = maxD
    const len = 2 * maxD + 2
    const v1 = new Int32Array(len).fill(-1)
    const v2 = new Int32Array(len).fill(-1)
    v1[off + 1] = 0
    v2[off + 1] = 0
    const delta = n - m
    const front = delta % 2 !== 0
    let k1start = 0
    let k1end = 0
    let k2start = 0
    let k2end = 0
    for (let d = 0; d < maxD; d++) {
      if (steps > budget) return null
      for (let k1 = -d + k1start; k1 <= d - k1end; k1 += 2) {
        steps++
        const i = off + k1
        let x1 = k1 === -d || (k1 !== d && v1[i - 1] < v1[i + 1]) ? v1[i + 1] : v1[i - 1] + 1
        let y1 = x1 - k1
        while (x1 < n && y1 < m && A[aLo + x1] === B[bLo + y1]) {
          x1++
          y1++
        }
        v1[i] = x1
        if (x1 > n) k1end += 2
        else if (y1 > m) k1start += 2
        else if (front) {
          const j = off + delta - k1
          if (j >= 0 && j < len && v2[j] !== -1 && x1 >= n - v2[j]) return [aLo + x1, bLo + y1]
        }
      }
      for (let k2 = -d + k2start; k2 <= d - k2end; k2 += 2) {
        steps++
        const i = off + k2
        let x2 = k2 === -d || (k2 !== d && v2[i - 1] < v2[i + 1]) ? v2[i + 1] : v2[i - 1] + 1
        let y2 = x2 - k2
        while (x2 < n && y2 < m && A[aHi - 1 - x2] === B[bHi - 1 - y2]) {
          x2++
          y2++
        }
        v2[i] = x2
        if (x2 > n) k2end += 2
        else if (y2 > m) k2start += 2
        else if (!front) {
          const j = off + delta - k2
          if (j >= 0 && j < len && v1[j] !== -1) {
            const x1 = v1[j]
            const y1 = off + x1 - j
            if (x1 >= n - x2) return [aLo + x1, bLo + y1]
          }
        }
      }
    }
    return null
  }

  solve(0, A.length, 0, B.length)
  return out
}
