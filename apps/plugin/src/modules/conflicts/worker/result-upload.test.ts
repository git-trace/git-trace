// The parts of a large Result: only a complete, ordered text is handed on.
import { assert, test } from 'orca/testing'
import { addResultPart, takeResult } from './result-upload.ts'

const part = (index: number, text: string, id = 'save-1', path = 'a.txt') => ({
  path,
  id,
  index,
  text,
})

test('the parts are joined in order, and can be taken only once', () => {
  assert.deepEqual(addResultPart('/r', part(0, 'one\n')), { received: 1 })
  assert.deepEqual(addResultPart('/r', part(1, 'two\n')), { received: 2 })
  assert.equal(takeResult('/r', 'a.txt', { id: 'save-1', parts: 2 }), 'one\ntwo\n')
  assert.throws(() => takeResult('/r', 'a.txt', { id: 'save-1', parts: 2 }), /did not arrive/)
})

test('a missing part refuses the text instead of handing on what came', () => {
  addResultPart('/r', part(0, 'one\n'))
  assert.throws(() => addResultPart('/r', part(2, 'three\n')), /nothing was written/)
  assert.throws(() => takeResult('/r', 'a.txt', { id: 'save-1', parts: 3 }), /nothing was written/)
  assert.throws(() => addResultPart('/r', part(1, 'two\n', 'never-started')))
})

test('a first part starts over, and saves of other files or repositories stay apart', () => {
  addResultPart('/r', part(0, 'old'))
  addResultPart('/r', part(0, 'new'))
  addResultPart('/r', part(0, 'other file', 'save-1', 'b.txt'))
  addResultPart('/other', part(0, 'other repository'))
  assert.equal(takeResult('/r', 'a.txt', { id: 'save-1', parts: 1 }), 'new')
  assert.equal(takeResult('/r', 'b.txt', { id: 'save-1', parts: 1 }), 'other file')
  assert.equal(takeResult('/other', 'a.txt', { id: 'save-1', parts: 1 }), 'other repository')
})
