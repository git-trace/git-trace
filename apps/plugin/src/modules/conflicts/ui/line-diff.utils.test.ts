// Line splitting and the line diff: exact round trips, expected hunks and the cost of large inputs.
import { assert, test } from 'orca/testing'
import { diffLines, splitLines, type Hunk } from './line-diff.utils.ts'

/** Replays hunks over `a` to rebuild the other side. */
const replayHunks = (a: string[], b: string[], hunks: Hunk[]): string[] => {
  const out: string[] = []
  let at = 0
  for (const h of hunks) {
    out.push(...a.slice(at, h.aStart), ...b.slice(h.bStart, h.bEnd))
    at = h.aEnd
  }
  return [...out, ...a.slice(at)]
}

test('splitLines keeps every terminator and joins back to the input', () => {
  assert.deepEqual(splitLines('p\r\nq\nr'), ['p\r\n', 'q\n', 'r'])
  assert.deepEqual(splitLines('\n\n'), ['\n', '\n'])
  assert.equal(splitLines('').length, 0)
  assert.deepEqual(splitLines('only\n'), ['only\n'])
  const text = 'a\r\n\nb\rc\nlast'
  assert.equal(splitLines(text).join(''), text)
})

test('diffLines reports a replacement, an insertion and a deletion', () => {
  const replaced = diffLines(['x', 'y', 'z'], ['x', 'Y', 'z'])
  assert.deepEqual(replaced, [{ aStart: 1, aEnd: 2, bStart: 1, bEnd: 2 }])
  const inserted = diffLines(['x', 'z'], ['x', 'y', 'z'])
  assert.deepEqual(inserted, [{ aStart: 1, aEnd: 1, bStart: 1, bEnd: 2 }])
  const deleted = diffLines(['x', 'y', 'z'], ['x', 'z'])
  assert.deepEqual(deleted, [{ aStart: 1, aEnd: 2, bStart: 1, bEnd: 1 }])
  assert.deepEqual(diffLines(['a'], []), [{ aStart: 0, aEnd: 1, bStart: 0, bEnd: 0 }])
  assert.deepEqual(diffLines([], ['a']), [{ aStart: 0, aEnd: 0, bStart: 0, bEnd: 1 }])
  assert.equal(diffLines([], []).length, 0)
  assert.equal(diffLines(['same'], ['same']).length, 0)
})

test('diffLines separates distant edits into separate hunks', () => {
  const a = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7']
  const b = ['h1', 'X', 'h3', 'h4', 'h5', 'Y', 'Z', 'h7']
  assert.deepEqual(diffLines(a, b), [
    { aStart: 1, aEnd: 2, bStart: 1, bEnd: 2 },
    { aStart: 5, aEnd: 6, bStart: 5, bEnd: 7 },
  ])
})

test('a final line that gains a newline differs from the one without', () => {
  assert.deepEqual(diffLines(['k\n', 'end'], ['k\n', 'end\n']), [
    { aStart: 1, aEnd: 2, bStart: 1, bEnd: 2 },
  ])
})

test('hunks rebuild the other side for pseudo-random inputs with many repeats', () => {
  let seed = 424242
  const roll = (n: number): number => {
    seed = (seed * 48271) % 2147483647
    return seed % n
  }
  for (let round = 0; round < 400; round++) {
    const alphabet = 2 + roll(5)
    const a = Array.from({ length: roll(40) }, () => String.fromCharCode(97 + roll(alphabet)))
    const b = Array.from({ length: roll(40) }, () => String.fromCharCode(97 + roll(alphabet)))
    const hunks = diffLines(a, b)
    assert.deepEqual(replayHunks(a, b, hunks), b)
    // Hunks are ordered and never overlap.
    hunks.forEach((h, k) => {
      assert.ok(h.aStart <= h.aEnd && h.bStart <= h.bEnd)
      if (k) assert.ok(hunks[k - 1].aEnd <= h.aStart && hunks[k - 1].bEnd <= h.bStart)
    })
  }
})

test('a file where every line changed (CRLF against LF) is one hunk, quickly', () => {
  const lf = Array.from({ length: 30000 }, (_, k) => `row ${k}\n`)
  const crlf = lf.map((l) => `${l.slice(0, -1)}\r\n`)
  const hunks = diffLines(lf, crlf)
  assert.equal(hunks.length, 1)
  assert.deepEqual(hunks[0], { aStart: 0, aEnd: 30000, bStart: 0, bEnd: 30000 })
})

test('a long file with scattered edits keeps one small hunk per edit', () => {
  const a = Array.from({ length: 60000 }, (_, k) => `entry ${k}\n`)
  const b = [...a]
  b[100] = 'changed\n'
  b.splice(30000, 0, 'inserted\n')
  b.splice(59000, 1)
  const hunks = diffLines(a, b)
  assert.equal(hunks.length, 3)
  assert.deepEqual(replayHunks(a, b, hunks), b)
})

test('a file made of one repeated line still diffs', () => {
  const a = Array.from({ length: 5000 }, () => '\n')
  const b = [...a, 'tail\n']
  assert.deepEqual(diffLines(a, b), [{ aStart: 5000, aEnd: 5000, bStart: 5000, bEnd: 5001 }])
})
