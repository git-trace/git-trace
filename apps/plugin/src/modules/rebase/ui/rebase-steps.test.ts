// The rebase dialog's plan: moving steps, the plans it refuses and what it sends.
import { assert, test } from 'orca/testing'
import { changesNothing, draftSteps, moveStep, planProblem, toRequest } from './rebase-steps.ts'

const commit = (hash: string) => ({ hash, author: 'Dev', time: 0, subject: hash, message: hash })
const original = ['a', 'b', 'c'].map(commit)

test('moving a step reorders the plan; a move out of range changes nothing', () => {
  const steps = draftSteps(original)
  assert.deepEqual(
    moveStep(steps, 2, 0).map((s) => s.hash),
    ['c', 'a', 'b'],
  )
  assert.equal(moveStep(steps, 0, 3), steps)
  assert.ok(changesNothing(steps, original))
  assert.ok(!changesNothing(moveStep(steps, 0, 1), original))
})

test('a plan must keep a commit, start with one that is not joined, and reword with a message', () => {
  const steps = draftSteps(original)
  assert.equal(planProblem(steps), null)
  const set = (k: number, change: object) =>
    steps.map((s, i) => (i === k ? { ...s, ...change } : s))
  assert.ok(planProblem(steps.map((s) => ({ ...s, action: 'drop' as const }))))
  assert.ok(planProblem(set(0, { action: 'fixup' })))
  assert.equal(planProblem(set(1, { action: 'squash' })), null)
  assert.ok(planProblem(set(1, { action: 'reword', newMessage: ' ' })))
})

test('only a reworded step sends a message', () => {
  const steps = draftSteps(original)
  steps[0] = { ...steps[0], action: 'reword', newMessage: 'better' }
  steps[1] = { ...steps[1], action: 'drop', newMessage: 'ignored' }
  assert.deepEqual(toRequest(steps), [
    { hash: 'a', action: 'reword', message: 'better' },
    { hash: 'b', action: 'drop' },
    { hash: 'c', action: 'pick' },
  ])
})
