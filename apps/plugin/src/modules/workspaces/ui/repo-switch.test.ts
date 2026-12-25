// Orca can move the panel to another worktree while a dialog is open. The worktrees of a project share
// their commits, so what the dialog was about to do would work there too, on the wrong branch.
import { assert, test } from 'orca/testing'
import type { Commit } from '#src/core/shared/git.types.ts'
import type { Branches } from '#src/modules/branches/branches.types.ts'
import { type PanelRequest, installFakePanel } from '../../../core/ui/fake-dom.testkit.ts'
import { state } from '../../../shell/panel.store.ts'
import { checkout, mergeRef } from '../../branches/ui/branch-ops.service.ts'
import { conflictsDialog, initConflictsDialog } from '../../conflicts/ui/conflicts.dialog.ts'
import { openRebase } from '../../rebase/ui/rebase.dialog.ts'
import { setRepo } from './workspace.controller.ts'

const A = '/work/a'
const B = '/work/b'
const commit = { hash: 'c'.repeat(40), subject: 'two', parents: [], refs: [] } as unknown as Commit

const branches = (repo: string): Branches => ({
  head: { branch: repo === A ? 'main' : 'lane', sha: 'f'.repeat(40) },
  locals: [],
  remotes: [],
  tags: [],
  remotesList: [],
})

/** Overrides of the worker's answers for the test that runs. */
let answers: Partial<Record<string, (input: Record<string, unknown>) => unknown>> = {}

const answer = ({ name, input }: PanelRequest): unknown => {
  const special = answers[name]
  if (special) return special(input)
  switch (name) {
    case 'git.branches':
      return branches(input.repo as string)
    case 'git.stashes':
      return []
    case 'git.status':
      return { files: [], inProgress: null, branch: 'x', oid: null, ahead: 0, behind: 0 }
    case 'git.log':
      return { commits: [], hasMore: false }
    case 'git.rebasePlan':
      return {
        commits: ['one', 'two'].map((subject, i) => ({
          hash: String(i).repeat(40),
          author: 'Dev',
          time: 0,
          subject,
          message: subject,
        })),
      }
    default:
      return { output: '' }
  }
}

const { find, requests, settle } = installFakePanel(answer)
initConflictsDialog()

const show = (repo: string): void => {
  answers = {}
  requests.length = 0
  Object.assign(state, { repo, branches: branches(repo), acting: false, tab: 'changes' })
}

/** Moves the panel to another worktree. The log view is not started here, so its part may fail. */
const switchTo = async (repo: string): Promise<void> => {
  await setRepo(repo).catch(() => undefined)
  await settle()
}

const writes = (): [unknown, unknown][] =>
  requests.filter((r) => r.name === 'git.action').map((r) => [r.input.op, r.input.repo])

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
  show(A)
  await openRebase(commit)
  dropFirstCommit()
  pressStart()
  await settle()
  assert.deepEqual(writes(), [['rebaseSteps', A]])
})

test('switching worktrees closes the rebase dialog, and nothing can be started from it', async () => {
  show(A)
  await openRebase(commit)
  dropFirstCommit()
  await switchTo(B)
  pressStart()
  await settle()
  assert.deepEqual(writes(), [])
  assert.equal(find('#rebaseModal').hidden, true)
})

test('a rebase plan that arrives after the switch does not open the dialog', async () => {
  show(A)
  let deliver = (): void => {}
  answers['git.rebasePlan'] = () =>
    new Promise((done) => {
      deliver = () => done({ commits: [] })
    })
  find('#rebaseModal').hidden = true
  const opening = openRebase(commit)
  await switchTo(B)
  deliver()
  await opening
  assert.equal(find('#rebaseModal').hidden, true)
})

test('switching worktrees cancels the question that is on screen', async () => {
  show(A)
  const merging = mergeRef('topic')
  await settle()
  await switchTo(B)
  submitDialog()
  await Promise.race([merging, settle()])
  assert.deepEqual(writes(), [])
})

test('a checkout that stashes first goes on in the worktree whose changes it stashed', async () => {
  show(A)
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
  show(A)
  answers['git.action'] = async () => {
    Object.assign(state, { repo: B })
    throw new Error('commit your changes or stash them')
  }
  find('.p-modal').hidden = true
  await Promise.race([checkout('topic'), settle()])
  assert.equal(find('.p-modal').hidden, true)
})

test('conflicts read for one worktree are never listed, or settled, in another', async () => {
  show(A)
  const conflictsOf = (path: string) => ({
    op: 'merge',
    files: [{ path, code: 'UU', type: 'both modified' }],
    oursLabel: 'ours',
    theirsLabel: 'theirs',
  })
  let deliver = (): void => {}
  answers['git.conflicts'] = ({ repo }) =>
    repo === A
      ? new Promise((done) => {
          deliver = () => done(conflictsOf('only-in-a.txt'))
        })
      : conflictsOf('only-in-b.txt')
  const opening = conflictsDialog.open()
  await switchTo(B)
  await conflictsDialog.open()
  deliver()
  await opening
  find('#conflictsModal').fire('click', { '[data-cf]': { cf: 'ours' } })
  await settle()
  const [write] = requests.filter((r) => r.name === 'git.action')
  assert.deepEqual([write.input.repo, write.input.paths], [B, ['only-in-b.txt']])
})
