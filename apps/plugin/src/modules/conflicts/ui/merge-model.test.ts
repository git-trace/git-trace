// Merge model: how the base is cut into segments, how decisions shape the Result, and its counters.
import { assert, test } from 'orca/testing'
import {
  hasConflictMarkers,
  isSettled,
  mergeTexts,
  mergedText,
  remaining,
  seekOpen,
  skipSide,
  typeOver,
  useOneSided,
  useSide,
  type ChangeSegment,
  type Merge,
} from './merge-model.ts'

const changes = (m: Merge): ChangeSegment[] =>
  m.segments.filter((s): s is ChangeSegment => s.shape === 'change')

const firstChange = (m: Merge): number => m.segments.findIndex((s) => s.shape === 'change')

/** Both sides rewrote the middle line differently. */
const clash = (): Merge =>
  mergeTexts('one\ntwo\nthree\n', 'one\n2-mine\nthree\n', 'one\n2-yours\nthree\n')

test('a change made by one side only is classified by its author', () => {
  const m = mergeTexts('x\ny\nz\n', 'x\nY!\nz\n', 'x\ny\nz\n')
  assert.deepEqual(
    changes(m).map((c) => c.origin),
    ['ours'],
  )
  const m2 = mergeTexts('x\ny\nz\n', 'x\ny\nz\n', 'x\ny\nz\nw\n')
  assert.deepEqual(
    changes(m2).map((c) => c.origin),
    ['theirs'],
  )
})

test('segments cover the base exactly, in order', () => {
  const base = 'l1\nl2\nl3\nl4\nl5\nl6\nl7\nl8\n'
  const m = mergeTexts(
    base,
    'l1\nA\nl3\nl4\nl5\nl6\nl7\nl8\nl9\n',
    'l1\nl2\nl3\nl4\nB\nl6\nl7\nl8\n',
  )
  const rebuilt = m.segments.map((s) => (s.shape === 'stable' ? s.lines : s.base).join('')).join('')
  assert.equal(rebuilt, base)
  assert.deepEqual(
    changes(m).map((c) => c.origin),
    ['ours', 'theirs', 'ours'],
  )
})

test('both sides making the same edit start settled with that text', () => {
  const m = mergeTexts('p\nq\n', 'p\nsame\n', 'p\nsame\n')
  assert.deepEqual(
    changes(m).map((c) => c.origin),
    ['same'],
  )
  assert.deepEqual(remaining(m), { conflicts: 0, changes: 0 })
  assert.equal(mergedText(m), 'p\nsame\n')
})

test('different edits of one line clash and the base shows until a side is used', () => {
  const m = clash()
  const i = firstChange(m)
  assert.equal(changes(m)[0].origin, 'conflict')
  assert.equal(mergedText(m), 'one\ntwo\nthree\n')
  assert.deepEqual(remaining(m), { conflicts: 1, changes: 0 })
  useSide(m, i, 'ours')
  assert.equal(mergedText(m), 'one\n2-mine\nthree\n')
  assert.equal(isSettled(m, i), false)
  assert.deepEqual(remaining(m), { conflicts: 0, changes: 0 })
})

test('edits on neighbouring lines are one clash, as git sees them', () => {
  const m = mergeTexts('1\n2\n3\n4\n', '1\nB\n3\n4\n', '1\n2\nC\n4\n')
  assert.equal(changes(m).length, 1)
  assert.equal(changes(m)[0].origin, 'conflict')
  assert.deepEqual(changes(m)[0].base, ['2\n', '3\n'])
})

test('two insertions at the same spot clash with an empty base', () => {
  const m = mergeTexts('top\nbottom\n', 'top\nO\nbottom\n', 'top\nT\nbottom\n')
  assert.equal(changes(m).length, 1)
  assert.equal(changes(m)[0].origin, 'conflict')
  assert.deepEqual(changes(m)[0].base, [])
})

test('using both sides stacks them in the order they were used', () => {
  const m = clash()
  const i = firstChange(m)
  useSide(m, i, 'theirs')
  useSide(m, i, 'ours')
  assert.equal(mergedText(m), 'one\n2-yours\n2-mine\nthree\n')
  assert.equal(isSettled(m, i), true)
  // A side already decided cannot be decided again.
  useSide(m, i, 'theirs')
  assert.equal(mergedText(m), 'one\n2-yours\n2-mine\nthree\n')
})

test('skipping the other side settles the change and keeps the Result', () => {
  const m = clash()
  const i = firstChange(m)
  useSide(m, i, 'theirs')
  skipSide(m, i, 'ours')
  assert.equal(isSettled(m, i), true)
  assert.equal(mergedText(m), 'one\n2-yours\nthree\n')
})

test('useOneSided applies only the changes nobody contests', () => {
  const m = mergeTexts('p\nq\nr\ns\nt\nu\n', 'p\nQ1\nr\ns\nt\nU1\n', 'p\nq\nr\nS2\nt\nU2\n')
  assert.deepEqual(remaining(m), { conflicts: 1, changes: 2 })
  useOneSided(m)
  assert.deepEqual(remaining(m), { conflicts: 1, changes: 0 })
  assert.equal(mergedText(m), 'p\nQ1\nr\nS2\nt\nu\n')
})

test('typed text settles a change and blocks later decisions', () => {
  const m = clash()
  const i = firstChange(m)
  typeOver(m, i, ['mine\n', 'twice\n'])
  assert.equal(isSettled(m, i), true)
  useSide(m, i, 'ours')
  skipSide(m, i, 'theirs')
  assert.equal(mergedText(m), 'one\nmine\ntwice\nthree\n')
})

test('CRLF lines and a missing final newline survive', () => {
  const m = mergeTexts('k\r\nm\r\nj\r\nn', 'k\r\nM\r\nj\r\nn', 'k\r\nm\r\nj\r\nN')
  useOneSided(m)
  assert.equal(mergedText(m), 'k\r\nM\r\nj\r\nN')
})

test('stacking a side that lacks a final newline keeps the lines apart', () => {
  const lf = mergeTexts('s\nt', 's\nO', 's\nT')
  useSide(lf, firstChange(lf), 'ours')
  useSide(lf, firstChange(lf), 'theirs')
  assert.equal(mergedText(lf), 's\nO\nT')
  const crlf = mergeTexts('s\r\nt', 's\r\nO', 's\r\nT')
  useSide(crlf, firstChange(crlf), 'theirs')
  useSide(crlf, firstChange(crlf), 'ours')
  assert.equal(mergedText(crlf), 's\r\nT\r\nO')
})

test('three identical files have nothing to decide', () => {
  const m = mergeTexts('same\n', 'same\n', 'same\n')
  assert.equal(changes(m).length, 0)
  assert.equal(mergedText(m), 'same\n')
  assert.equal(seekOpen(m, -1, 1), -1)
})

test('empty base: both sides adding different content clash', () => {
  const m = mergeTexts('', 'mine\n', 'yours\n')
  assert.equal(changes(m)[0].origin, 'conflict')
  assert.deepEqual(changes(m)[0].base, [])
})

test('seekOpen wraps around in both directions and skips settled changes', () => {
  const m = mergeTexts('1\n2\n3\n4\n5\n6\n7\n', '1\nA\n3\n4\n5\nB\n7\n', '1\n2\n3\n4\n5\n6\n7\n')
  const [first, second] = m.segments.flatMap((s, i) => (s.shape === 'change' ? [i] : []))
  assert.equal(seekOpen(m, -1, 1), first)
  assert.equal(seekOpen(m, first, 1), second)
  assert.equal(seekOpen(m, second, 1), first)
  assert.equal(seekOpen(m, first, -1), second)
  useSide(m, first, 'ours')
  assert.equal(seekOpen(m, second, 1), second)
})

test('hasConflictMarkers wants a marker at the start of a line', () => {
  assert.equal(hasConflictMarkers('x\n<<<<<<< ours\nk\n=======\nj\n>>>>>>> theirs\n'), true)
  assert.equal(hasConflictMarkers('x\n>>>>>>> other\n'), true)
  assert.equal(hasConflictMarkers('<<<<<<<\r\n'), true)
  assert.equal(hasConflictMarkers('  <<<<<<< indented\n'), false)
  assert.equal(hasConflictMarkers('Heading\n=======\nbody\n'), false)
  assert.equal(hasConflictMarkers('<<<<<<<<< eight\n'), false)
  assert.equal(hasConflictMarkers(''), false)
})
