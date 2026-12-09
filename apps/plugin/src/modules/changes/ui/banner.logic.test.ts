// Banner decisions for each state of the repository.
import { assert, test } from 'orca/testing'
import type { RepoStatus } from '#src/modules/changes/changes.types.ts'
import { planBanner } from './banner.logic.ts'

const status = (inProgress: RepoStatus['inProgress'], conflicted: number): RepoStatus => ({
  branch: 'main',
  oid: 'abc',
  upstream: null,
  ahead: 0,
  behind: 0,
  inProgress,
  files: Array.from({ length: conflicted }, (_, n) => ({
    path: `f${n}.txt`,
    index: 'U',
    worktree: 'U',
    kind: 'conflict' as const,
  })),
})

const actions = (plan: ReturnType<typeof planBanner>): string[] => plan.buttons.map((b) => b.action)

test('a clean repository shows no banner', () => {
  assert.equal(planBanner(null, false).text, '')
  assert.equal(planBanner(status(null, 0), false).text, '')
})

test('conflicts without an operation only offer to resolve them', () => {
  const plan = planBanner(status(null, 1), false)
  assert.equal(plan.text, '1 conflict to resolve.')
  assert.equal(plan.warn, true)
  assert.deepEqual(actions(plan), ['resolve'])
})

test('conflicts during a rebase also offer to abort it', () => {
  const plan = planBanner(status('rebase', 2), false)
  assert.equal(plan.text, 'Rebase in progress with 2 conflicts.')
  assert.deepEqual(actions(plan), ['resolve', 'abort'])
  assert.equal(plan.buttons[1].label, 'Abort Rebase')
})

test('a merge with every conflict resolved is committed', () => {
  const plan = planBanner(status('merge', 0), false)
  assert.equal(plan.warn, false)
  assert.deepEqual(actions(plan), ['commitMerge', 'abort'])
})

test('a paused patch series can continue or skip the patch', () => {
  const plan = planBanner(status('am', 0), false)
  assert.equal(plan.text, 'git am paused: nothing is in conflict.')
  assert.deepEqual(actions(plan), ['continue', 'skip', 'abort'])
  assert.equal(plan.buttons[1].label, 'Skip this patch')
  assert.equal(planBanner(status('revert', 0), false).buttons[1].label, 'Skip this commit')
})

test('a kept stash is offered for dropping when nothing else is going on', () => {
  const plan = planBanner(status(null, 0), true)
  assert.equal(plan.text, 'Conflicts resolved. The stash was kept.')
  assert.deepEqual(actions(plan), ['dropStash', 'dismiss'])
  assert.equal(planBanner(status('merge', 0), true).text.startsWith('Merge in progress'), true)
})
