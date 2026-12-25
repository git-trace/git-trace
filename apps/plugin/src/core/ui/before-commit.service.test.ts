// A host that wants to be asked before a commit (VS Code, about unsaved files): what its answer does to
// the commit and to the message. Without one, as in Orca, commits go as commit-box.test.ts has them.
import { assert, test } from 'orca/testing'
import { state } from '../../shell/panel.store.ts'
import { conflictsDialog } from '../../modules/conflicts/ui/conflicts.dialog.ts'
import { startPanel } from '../../modules/workspaces/ui/panel-views.testkit.ts'
import { setRepo } from '../../modules/workspaces/ui/workspace.controller.ts'

const A = '/work/a'
const B = '/work/b'

const changed = (index: string, worktree: string) => ({
  files: [{ path: 'a.txt', kind: 'changed', index, worktree }],
  inProgress: null,
  branch: 'main',
  oid: null,
  ahead: 0,
  behind: 0,
})

const answers: Partial<Record<string, (input: Record<string, unknown>) => unknown>> = {}
const { find, settle, writes, requests } = startPanel(answers)
const page = document as unknown as { createElement: () => ReturnType<typeof find> }
const { createElement } = page
const made: ReturnType<typeof find>[] = []
page.createElement = () => {
  const el = createElement()
  made.push(el)
  return el
}
const toasts = (): string[] =>
  made.flatMap((el) => /c-toast_title">([^<]*)</.exec(el.innerHTML)?.[1] ?? [])

/** Opens A with a message written. `host` answers the question; the result is what it was asked. */
const start = async (host: () => Promise<boolean>, status = changed('M', '.')) => {
  answers['git.status'] = () => status
  await setRepo(B)
  await setRepo(A)
  await settle()
  Object.assign(state, { acting: false })
  find('#commitMessage').value = 'fix the parser'
  requests.length = 0
  made.length = 0
  const asked: unknown[] = []
  const beforeCommit = (commit: unknown): Promise<boolean> => {
    asked.push(commit)
    return host()
  }
  Object.assign(orca, { beforeCommit })
  return asked
}

const click = async (button: string): Promise<void> => {
  find(button).fire('click')
  await settle()
}

test('the commit and its push go on when the host lets them', async () => {
  const asked = await start(async () => true)
  await click('#commitPushBtn')
  assert.deepEqual(asked, [{ repo: A, all: false }])
  assert.deepEqual(writes(), [
    ['commit', A],
    ['push', A],
  ])
})

test('the host hears that every tracked change is committed, after that was agreed to', async () => {
  const asked = await start(async () => true, changed('.', 'M'))
  await click('#commitBtn')
  assert.deepEqual(asked, [])
  ;(find('.p-modal').querySelector('form') as ReturnType<typeof find>).fire('submit')
  await settle()
  assert.deepEqual(asked, [{ repo: A, all: true }])
  assert.equal(requests.find((r) => r.name === 'git.action')?.input.all, true)
})

test('a cancelled commit leaves the message and Amend, and nothing is pushed', async () => {
  await start(async () => false)
  find('#amend').checked = true
  await click('#commitPushBtn')
  assert.deepEqual([writes(), toasts()], [[], []])
  assert.deepEqual([find('#commitMessage').value, find('#amend').checked], ['fix the parser', true])
})

test('nothing is committed when the host fails, and that is said', async () => {
  await start(() => Promise.reject(new Error('Could not save a.txt.')))
  await click('#commitPushBtn')
  assert.deepEqual([writes(), toasts()], [[], ['Nothing was committed']])
  assert.equal(find('#commitMessage').value, 'fix the parser')
  // Files that were saved before the failure have changes now that are not staged.
  assert.ok(requests.some((r) => r.name === 'git.status'))
})

test('a second click while the host asks neither asks nor commits again', async () => {
  let allow: () => void = () => {}
  const asked = await start(() => new Promise((resolve) => (allow = () => resolve(true))))
  await click('#commitBtn')
  await click('#commitBtn')
  allow()
  await settle()
  assert.deepEqual([asked.length, writes()], [1, [['commit', A]]])
})

test('the commit stays with its repository when the panel moves on during the question', async () => {
  let allow: () => void = () => {}
  await start(() => new Promise((resolve) => (allow = () => resolve(true))))
  await click('#commitBtn')
  await setRepo(B)
  allow()
  await settle()
  assert.deepEqual(writes(), [['commit', A]])
})

test('the host is not asked while another action is at work: the commit is refused', async () => {
  const asked = await start(async () => true)
  state.acting = true
  await click('#commitBtn')
  assert.deepEqual([asked, writes(), toasts()], [[], [], ['Another Git action is running']])
})

test('a merge commit asks as well', async () => {
  for (const may of [false, true]) {
    const asked = await start(async () => may)
    await conflictsDialog.finish('commitMerge', 'merge')
    await settle()
    assert.deepEqual(asked, [{ repo: A, all: false }])
    assert.deepEqual(writes(), may ? [['commitMerge', A]] : [])
  }
})
