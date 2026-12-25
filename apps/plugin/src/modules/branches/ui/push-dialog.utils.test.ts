// What the push dialog says: where the push goes, and the question about a branch that tracks one of
// another name.
import { assert, test } from 'orca/testing'
import type { LocalBranch, PushTargets } from '#src/modules/branches/branches.types.ts'
import { planMessage, targetQuestion } from './push-dialog.utils.ts'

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

const goesTo = (target: string, more: { isNew?: boolean; setsUpstream?: boolean } = {}) => ({
  stamp: 'x',
  question: null,
  target,
  isNew: false,
  setsUpstream: false,
  ...more,
})

test('a push to the upstream counts what goes out and what was not pulled', () => {
  const branch = local({ upstream: 'origin/foo', ahead: 2, behind: 1 })
  assert.equal(
    planMessage(branch, goesTo('origin/foo')),
    '2 commits to origin/foo\nThe remote has 1 commit you have not pulled.',
  )
})

test('a push to anywhere else names the place, not the upstream', () => {
  const tracked = local({ upstream: 'origin/foo' })
  assert.equal(
    planMessage(tracked, goesTo('fork/foo', { isNew: true })),
    'To fork/foo (new); the upstream stays origin/foo.',
  )
  assert.equal(
    planMessage(tracked, goesTo('refs/for/main on origin')),
    'To refs/for/main on origin; the upstream stays origin/foo.',
  )
  const fresh = local({ upstream: null })
  assert.equal(
    planMessage(fresh, goesTo('origin/foo', { isNew: true, setsUpstream: true })),
    'To origin/foo (new); the upstream branch is set.',
  )
  assert.equal(planMessage(fresh, goesTo('refs/for/main on origin')), 'To refs/for/main on origin.')
  assert.equal(planMessage(undefined, goesTo('origin/foo')), 'To origin/foo.')
})

test('an upstream that was deleted on the remote is created again', () => {
  const gone = local({ upstream: 'origin/foo', gone: true, ahead: 0 })
  assert.equal(planMessage(gone, goesTo('origin/foo', { isNew: true })), 'To origin/foo (new).')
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
