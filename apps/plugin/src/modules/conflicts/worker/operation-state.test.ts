// Operation detection: how the state files of a stopped git operation map to its name.
import { assert, test } from 'orca/testing'
import { classifyOperation, type OperationFacts } from './operation-state.ts'
import { conflictType } from './conflicts.ts'

/** Facts with only the named ones switched on. */
const facts = (...on: (keyof OperationFacts)[]): OperationFacts => ({
  merge: on.includes('merge'),
  rebaseMerge: on.includes('rebaseMerge'),
  rebaseApply: on.includes('rebaseApply'),
  applying: on.includes('applying'),
  cherryPick: on.includes('cherryPick'),
  revert: on.includes('revert'),
})

test('no state file means no operation', () => {
  assert.equal(classifyOperation(facts()), null)
})

test('each marker maps to its operation', () => {
  assert.equal(classifyOperation(facts('merge')), 'merge')
  assert.equal(classifyOperation(facts('rebaseMerge')), 'rebase')
  assert.equal(classifyOperation(facts('cherryPick')), 'cherry-pick')
  assert.equal(classifyOperation(facts('revert')), 'revert')
})

test('rebase-apply is a rebase, or an am run when its applying marker exists', () => {
  assert.equal(classifyOperation(facts('rebaseApply')), 'rebase')
  assert.equal(classifyOperation(facts('rebaseApply', 'applying')), 'am')
  // A stray applying marker without its folder says nothing.
  assert.equal(classifyOperation(facts('applying')), null)
})

test('a merge outranks the others, and am outranks rebase-merge', () => {
  assert.equal(classifyOperation(facts('merge', 'rebaseMerge', 'revert')), 'merge')
  assert.equal(classifyOperation(facts('rebaseMerge', 'rebaseApply', 'applying')), 'am')
  assert.equal(classifyOperation(facts('cherryPick', 'revert')), 'cherry-pick')
})

test('conflict codes are described, unknown ones fall back', () => {
  const expected: [string, string][] = [
    ['UU', 'both modified'],
    ['AA', 'both added'],
    ['AU', 'added by you'],
    ['UA', 'added by them'],
    ['DU', 'deleted by you'],
    ['UD', 'deleted by them'],
    ['DD', 'both deleted'],
    ['??', 'conflict'],
  ]
  for (const [code, words] of expected) assert.equal(conflictType(code), words)
})
