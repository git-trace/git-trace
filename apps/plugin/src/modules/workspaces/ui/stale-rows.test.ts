// The rows on screen belong to the repository they were read from. When the panel moves to another one
// they go at once: a click that lands before the new data has arrived must not act on the new repository.
import { assert, test } from 'orca/testing'
import { state } from '../../../shell/panel.store.ts'
import { later, startPanel } from './panel-views.testkit.ts'
import { setRepo } from './workspace.controller.ts'

const A = '/work/a'
const B = '/work/b'
const READS = ['git.branches', 'git.stashes', 'git.status', 'git.log', 'git.details']

const sha = (digit: string): string => digit.repeat(40)
const commitOf = (repo: string) => ({
  hash: sha(repo === A ? 'a' : 'b'),
  parents: [],
  author: 'Dev',
  email: 'dev@example.test',
  time: 0,
  refs: [],
  subject: `made in ${repo}`,
})
const detailsOf = (repo: string) => ({
  ...commitOf(repo),
  committer: 'Dev',
  committerEmail: 'dev@example.test',
  committed: 0,
  message: `made in ${repo}`,
  files: [],
})
const local = (name: string) => ({
  name,
  sha: sha('f'),
  upstream: `origin/${name}`,
  ahead: 3,
  behind: 0,
  gone: false,
  current: true,
  date: 0,
  subject: '',
})

const changed = { path: 'same.txt', kind: 'changed', index: '.', worktree: 'M' }
const conflicted = { path: 'fight.txt', kind: 'conflict', index: 'U', worktree: 'U' }

/** What each repository holds: a change to the same file, a branch, a stash and a commit of its own. */
const contents = (name: string, repo: string): unknown => {
  const branch = repo === A ? 'only-in-a' : 'only-in-b'
  switch (name) {
    case 'git.branches':
      return {
        head: { branch, sha: sha('f') },
        locals: [local(branch)],
        remotes: [],
        tags: [],
        remotesList: ['origin'],
      }
    case 'git.stashes':
      return [{ ref: 'stash@{0}', sha: sha('5'), date: 0, message: `stashed in ${repo}` }]
    case 'git.status':
      return { files: [changed], inProgress: null, branch, oid: null, ahead: 0, behind: 0 }
    case 'git.log':
      return { commits: [commitOf(repo)], hasMore: false }
    default:
      return detailsOf(repo)
  }
}

const answers: Record<string, (input: Record<string, unknown>) => unknown> = {}
const { find, requests, settle, writes } = startPanel(answers)

const html = (selector: string): string => find(selector).innerHTML
const press = (list: string, action: string, at: Record<string, string>): void =>
  find(list).fire('click', { '[data-a]': { a: action, ...at } })
const submitDialog = (): void =>
  (find('.p-modal').querySelector('form') as ReturnType<typeof find>).fire('submit')

const answerEverything = (): void => {
  for (const name of READS) answers[name] = ({ repo }) => contents(name, repo as string)
}

/** Shows A in full; B is not going to answer when the panel moves there. */
const showAWithSlowB = async (): Promise<void> => {
  answerEverything()
  state.repo = null
  await setRepo(A)
  await settle()
  for (const name of READS)
    answers[name] = ({ repo }) => (repo === B ? later().answer : contents(name, repo as string))
  requests.length = 0
}

test('Stage and Rollback on a row of the other repository do nothing', async () => {
  for (const [list, action, at] of [
    ['#changesList', 'stage', { i: '0' }],
    ['#changesList', 'discard', { i: '0' }],
    ['#changesList', 'stashApply', { k: '0' }],
    ['#changesList', 'stashDrop', { k: '0' }],
  ] as const) {
    await showAWithSlowB()
    assert.match(html('#changesList'), /same\.txt/)
    void setRepo(B)
    press(list, action, at)
    await settle()
    submitDialog()
    await settle()
    assert.deepEqual(writes(), [], action)
  }
})

test('every list is empty as soon as the panel moves', async () => {
  await showAWithSlowB()
  assert.match(html('#branchTree'), /only-in-a/)
  assert.match(html('#branchSelect'), /only-in-a/)
  assert.equal(find('#changesCount').textContent, '1')
  assert.equal(find('#pushCount').textContent, '3')
  assert.equal(state.commits.length, 1)
  void setRepo(B)
  for (const list of ['#changesList', '#branchTree', '#branchSelect', '#boardList'])
    assert.equal(/only-in-a|same\.txt|stashed in/.test(html(list)), false, list)
  assert.equal(html('#changesList').includes('Working tree clean'), false)
  assert.equal(find('#branchChip').hidden, true)
  assert.deepEqual(
    ['#changesCount', '#pushCount'].map((count) => find(count).textContent),
    ['', ''],
  )
  assert.deepEqual([state.commits.length, state.rows.length, state.hasMore], [0, 0, false])
})

test('a branch or commit row of the other repository cannot be opened', async () => {
  await showAWithSlowB()
  void setRepo(B)
  requests.length = 0
  find('#branchTree').fire('dblclick', { '.c-tree_node': { i: '1' } })
  find('#rows').fire('click', { '.c-log_row[data-i]': { i: '0' } })
  await settle()
  assert.deepEqual(writes(), [])
  assert.equal(requests.filter((r) => r.name === 'git.details').length, 0)
})

test('commit details that arrive after the move are not shown, nor picked onto the other branch', async () => {
  await showAWithSlowB()
  const slow = later()
  answers['git.details'] = () => slow.answer
  find('#rows').fire('click', { '.c-log_row[data-i]': { i: '0' } })
  await settle()
  void setRepo(B)
  slow.give(detailsOf(A))
  await settle()
  assert.equal(state.details, null)
  assert.equal(html('#detailsPane').includes('made in'), false)
  find('#detailsPane').fire('click', { '[data-act-commit]': { actCommit: 'pick' } })
  await settle()
  assert.deepEqual(writes(), [])
})

test('the banner of an operation in the other repository goes with it', async () => {
  await showAWithSlowB()
  answers['git.status'] = ({ repo }) =>
    repo === B
      ? later().answer
      : { ...(contents('git.status', A) as object), files: [conflicted], inProgress: 'merge' }
  state.repo = null
  await setRepo(A)
  await settle()
  assert.equal(find('#banner').hidden, false)
  void setRepo(B)
  assert.equal(find('#banner').hidden, true)
})

test('cards of a board read for the other repository are not drawn', async () => {
  await showAWithSlowB()
  const slow = later()
  answers['worktrees.board'] = () => slow.answer
  find('#boardRefresh').fire('click')
  await settle()
  void setRepo(B)
  state.repo = A // back again before the answer, which was asked for an earlier visit
  slow.give({ rows: [], branches: ['only-in-a'], base: 'only-in-a', exact: true })
  await settle()
  assert.equal(html('#boardBase').includes('only-in-a'), false)
  state.repo = B
})

test('coming straight back reads everything again instead of waiting for the first visit', async () => {
  answerEverything()
  const firstBranches = later()
  answers['git.branches'] = () => firstBranches.answer
  void setRepo(A)
  answerEverything()
  await Promise.race([setRepo(B), settle()])
  assert.deepEqual(state.commits[0]?.subject, `made in ${B}`)
  void setRepo(A)
  await settle()
  assert.deepEqual(state.commits[0]?.subject, `made in ${A}`)
  firstBranches.give(contents('git.branches', A))
  await settle()
  assert.deepEqual(state.commits[0]?.subject, `made in ${A}`)
})
