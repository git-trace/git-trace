// Orca can move the panel to another worktree while a dialog is open. The worktrees of a project share
// their commits, so what the dialog was about to do would work there too, on the wrong branch.
import { assert, test } from 'orca/testing'
import type { Commit } from '#src/core/shared/git.types.ts'
import type { Branches, LocalBranch } from '#src/modules/branches/branches.types.ts'
import { state } from '../../../shell/panel.store.ts'
import { checkout, deleteBranch, mergeRef, push } from '../../branches/ui/branch-ops.service.ts'
import { conflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { openRebase } from '../../rebase/ui/rebase.dialog.ts'
import { later, startPanel } from './panel-views.testkit.ts'
import { setRepo } from './workspace.controller.ts'

const A = '/work/a'
const B = '/work/b'
const commit = { hash: 'c'.repeat(40), subject: 'two', parents: [], refs: [] } as unknown as Commit

const branches = (repo: string): Branches => ({
  head: { branch: repo === A ? 'main' : 'lane', sha: 'f'.repeat(40) },
  locals: [{ name: 'topic', upstream: 'origin/main', ahead: 1, behind: 0 } as LocalBranch],
  remotes: [],
  tags: [],
  remotesList: ['origin'],
})

const plan = {
  commits: ['one', 'two'].map((subject, i) => ({
    hash: String(i).repeat(40),
    author: 'Dev',
    time: 0,
    subject,
    message: subject,
  })),
}

/** The worker's answers; a test adds its own, which last until the next test. */
const answers: Partial<Record<string, (input: Record<string, unknown>) => unknown>> = {}
const { find, requests, settle, writes } = startPanel(answers)

/** Moves the panel to another worktree, all the way: a step that throws fails the test. */
const switchTo = async (repo: string): Promise<void> => {
  await setRepo(repo)
  await settle()
}

const show = async (repo: string): Promise<void> => {
  for (const name of Object.keys(answers)) delete answers[name]
  answers['git.branches'] = (input) => branches(input.repo as string)
  answers['git.rebasePlan'] = () => plan
  Object.assign(state, { acting: false, tab: 'changes' })
  await switchTo(repo)
  requests.length = 0
}

const submitDialog = (): void =>
  (find('.p-modal').querySelector('form') as ReturnType<typeof find>).fire('submit')

const dropFirstCommit = (): void => {
  const picker = Object.assign(find('#unused'), { value: 'drop', dataset: { act: '0' } })
  find('#rebaseModal').fire(
    'change',
    {},
    { target: Object.assign(picker, { closest: () => picker }) },
  )
}
const pressStart = (): void => find('#rebaseModal').fire('click', { '[data-rb]': { rb: 'start' } })

test('the rebase dialog runs on the worktree it was opened for', async () => {
  await show(A)
  await openRebase(commit)
  dropFirstCommit()
  pressStart()
  await settle()
  assert.deepEqual(writes(), [['rebaseSteps', A]])
})

test('switching worktrees closes the rebase dialog, and nothing can be started from it', async () => {
  await show(A)
  await openRebase(commit)
  dropFirstCommit()
  await switchTo(B)
  pressStart()
  await settle()
  assert.deepEqual(writes(), [])
  assert.equal(find('#rebaseModal').hidden, true)
})

test('a rebase plan that arrives after the switch does not open the dialog', async () => {
  await show(A)
  const slowPlan = later()
  answers['git.rebasePlan'] = () => slowPlan.answer
  find('#rebaseModal').hidden = true
  const opening = openRebase(commit)
  await switchTo(B)
  slowPlan.give(plan)
  await opening
  assert.equal(find('#rebaseModal').hidden, true)
})

test('switching worktrees cancels the question that is on screen', async () => {
  await show(A)
  const merging = mergeRef('topic')
  await settle()
  await switchTo(B)
  submitDialog()
  await Promise.race([merging, settle()])
  assert.deepEqual(writes(), [])
})

test('a checkout that stashes first goes on in the worktree whose changes it stashed', async () => {
  await show(A)
  let attempts = 0
  answers['git.action'] = async ({ op }) => {
    if (op === 'checkout' && attempts++ === 0) throw new Error('commit your changes or stash them')
    // The panel moves on while git stashes.
    if (op === 'stash') Object.assign(state, { repo: B })
    return { output: '' }
  }
  const switching = checkout('topic')
  await settle()
  submitDialog()
  await switching
  assert.deepEqual(writes(), [
    ['checkout', A],
    ['stash', A],
    ['checkout', A],
  ])
})

test('a refused checkout asks nothing once the panel shows another worktree', async () => {
  await show(A)
  answers['git.action'] = async () => {
    Object.assign(state, { repo: B })
    throw new Error('commit your changes or stash them')
  }
  find('.p-modal').hidden = true
  await Promise.race([checkout('topic'), settle()])
  assert.equal(find('.p-modal').hidden, true)
})

const conflictsOf = (path: string) => ({
  op: 'merge',
  files: [{ path, code: 'UU', type: 'both modified' }],
  oursLabel: 'ours',
  theirsLabel: 'theirs',
})

test('switching worktrees closes the conflicts dialog, and nothing can be settled from it', async () => {
  await show(A)
  answers['git.conflicts'] = () => conflictsOf('only-in-a.txt')
  await conflictsDialog.open()
  assert.equal(find('#conflictsModal').hidden, false)
  await switchTo(B)
  assert.equal(find('#conflictsModal').hidden, true)
  find('#conflictsModal').fire('click', { '[data-cf]': { cf: 'ours' } })
  await settle()
  assert.deepEqual(writes(), [])
})

test('conflicts read for one worktree are never listed, or settled, in another', async () => {
  await show(A)
  const slowConflicts = later()
  answers['git.conflicts'] = ({ repo }) =>
    repo === A ? slowConflicts.answer : conflictsOf('only-in-b.txt')
  const opening = conflictsDialog.open()
  await switchTo(B)
  await conflictsDialog.open()
  slowConflicts.give(conflictsOf('only-in-a.txt'))
  await opening
  find('#conflictsModal').fire('click', { '[data-cf]': { cf: 'ours' } })
  await settle()
  const [write] = requests.filter((r) => r.name === 'git.action')
  assert.deepEqual([write.input.repo, write.input.paths], [B, ['only-in-b.txt']])
})

test('a push whose destination arrives after the switch asks nothing and pushes nothing', async () => {
  await show(A)
  const slowTargets = later()
  answers['git.pushTargets'] = () => slowTargets.answer
  const pushing = push('topic')
  await settle()
  await switchTo(B)
  find('.p-modal').hidden = true
  slowTargets.give({
    upstream: 'origin/main',
    own: 'origin/topic',
    ownExists: false,
    preferred: 'own',
    retracks: true,
  })
  await Promise.race([pushing, settle()])
  assert.equal(find('.p-modal').hidden, true)
  submitDialog()
  await settle()
  assert.deepEqual(writes(), [])
})

test('a refused delete does not offer to force it in another worktree', async () => {
  await show(A)
  answers['git.action'] = async () => {
    await switchTo(B)
    throw new Error("error: the branch 'topic' is not fully merged")
  }
  const deleting = deleteBranch('topic')
  await settle()
  submitDialog()
  await settle()
  find('.p-modal').hidden = true
  await Promise.race([deleting, settle()])
  assert.equal(find('.p-modal').hidden, true)
  submitDialog()
  await settle()
  assert.deepEqual(writes(), [['deleteBranch', A]])
})
