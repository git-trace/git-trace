// The push dialog of a branch that tracks a branch of another name: when it asks, and what it offers.
import { assert, test } from 'orca/testing'
import type { LocalBranch, PushTargets } from '#src/modules/branches/branches.types.ts'
import { targetQuestion, tracksOtherName } from './push-dialog.utils.ts'

const local = (over: Partial<LocalBranch> = {}): LocalBranch => ({
  name: 'foo',
  sha: 'a'.repeat(40),
  upstream: 'origin/main',
  ahead: 2,
  behind: 0,
  gone: false,
  current: false,
  date: 0,
  subject: '',
  ...over,
})

const targets = (over: Partial<PushTargets> = {}): PushTargets => ({
  upstream: 'origin/main',
  own: 'origin/foo',
  ownExists: false,
  preferred: 'own',
  retracks: true,
  ...over,
})

test('only an upstream with another name raises the question', () => {
  assert.equal(tracksOtherName(local(), ['origin']), true)
  assert.equal(tracksOtherName(local({ upstream: 'origin/foo' }), ['origin']), false)
  assert.equal(tracksOtherName(local({ upstream: null }), ['origin']), false)
  assert.equal(tracksOtherName(undefined, ['origin']), false)
  // A remote with a slash in its name, and a branch whose name ends like another one.
  assert.equal(tracksOtherName(local({ upstream: 'team/a/foo' }), ['team/a']), false)
  assert.equal(tracksOtherName(local({ upstream: 'origin/x/foo' }), ['origin']), true)
})

test('the branch of its own name comes first and is preselected; the upstream says what it does', () => {
  const asked = targetQuestion(local(), targets())
  assert.equal(asked.choice, 'own')
  assert.match(asked.message, /foo tracks origin\/main/)
  assert.deepEqual(
    asked.choices.map((c) => [c.value, c.label]),
    [
      ['own', 'origin/foo (new)'],
      ['upstream', 'origin/main'],
    ],
  )
  assert.match(asked.choices[0].hint, /becomes the upstream/)
  assert.match(asked.choices[1].hint, /2 commits/)
})

test('a config that keeps the upstream is respected, in the wording and in the selection', () => {
  const kept = targetQuestion(local(), targets({ retracks: false, ownExists: true }))
  assert.equal(kept.choices[0].label, 'origin/foo')
  assert.match(kept.choices[0].hint, /stays origin\/main/)
  assert.equal(targetQuestion(local(), targets({ preferred: 'upstream' })).choice, 'upstream')
})

test('commits waiting on the upstream are mentioned', () => {
  assert.match(
    targetQuestion(local({ behind: 3 }), targets()).choices[1].hint,
    /3 commits.*not pulled/,
  )
})
