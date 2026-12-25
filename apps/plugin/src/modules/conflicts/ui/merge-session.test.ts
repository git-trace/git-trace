// Merge session: undo history, typing runs, restart and the dirty flag, without any DOM.
import { assert, test } from 'orca/testing'
import type { ConflictData } from '#src/modules/conflicts/conflicts.types.ts'
import { mergedText, useSide } from './merge-model.ts'
import { createMergeSession } from './merge-session.ts'

const data = (over: Partial<ConflictData> = {}): ConflictData => ({
  path: 'notes.txt',
  base: 'a\nb\nc\n',
  ours: 'a\nO\nc\n',
  theirs: 'a\nT\nc\n',
  current: null,
  whole: false,
  deleted: null,
  mode: '100644',
  stamp: '',
  ...over,
})

const changeIndex = (s: ReturnType<typeof createMergeSession>): number =>
  s.current().segments.findIndex((seg) => seg.shape === 'change')

test('a fresh session is clean and shows the base for an open conflict', () => {
  const s = createMergeSession(data())
  assert.equal(s.isDirty(), false)
  assert.equal(s.allSettled(), false)
  assert.equal(mergedText(s.current()), 'a\nb\nc\n')
})

test('a decision is one undo step and makes the session dirty', () => {
  const s = createMergeSession(data())
  const i = changeIndex(s)
  s.decide((m) => useSide(m, i, 'ours'))
  assert.equal(mergedText(s.current()), 'a\nO\nc\n')
  assert.equal(s.isDirty(), true)
  assert.equal(s.undo(), true)
  assert.equal(mergedText(s.current()), 'a\nb\nc\n')
  assert.equal(s.undo(), false)
})

test('typing in one segment is a single undo step until typing stops', () => {
  const s = createMergeSession(data())
  const i = changeIndex(s)
  s.type(i, ['x\n'])
  s.type(i, ['xy\n'])
  s.type(i, ['xyz\n'])
  assert.equal(mergedText(s.current()), 'a\nxyz\nc\n')
  s.undo()
  assert.equal(mergedText(s.current()), 'a\nb\nc\n')
  s.type(i, ['p\n'])
  s.stopTyping()
  s.type(i, ['q\n'])
  s.undo()
  assert.equal(mergedText(s.current()), 'a\np\nc\n')
})

test('restart discards decisions but can itself be undone', () => {
  const s = createMergeSession(data())
  const i = changeIndex(s)
  s.decide((m) => useSide(m, i, 'theirs'))
  s.restart()
  assert.equal(mergedText(s.current()), 'a\nb\nc\n')
  s.undo()
  assert.equal(mergedText(s.current()), 'a\nT\nc\n')
})

test('adoptWorkingCopy replaces the merge with the file on disk', () => {
  const s = createMergeSession(data({ current: 'a\nhand edited\nc\n' }))
  s.adoptWorkingCopy()
  assert.equal(mergedText(s.current()), 'a\nhand edited\nc\n')
  assert.equal(s.allSettled(), true)
})

test('the line ending follows the Yours side', () => {
  assert.equal(createMergeSession(data()).eol, '\n')
  assert.equal(createMergeSession(data({ ours: 'a\r\nO\r\nc\r\n' })).eol, '\r\n')
})
