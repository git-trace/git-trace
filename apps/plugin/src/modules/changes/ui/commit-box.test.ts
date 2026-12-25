// The commit box when the panel moves to another repository: a message belongs to the repository it
// was written in, and Amend never applies to one the person did not tick it for.
import { assert, test } from 'orca/testing'
import { startPanel } from '../../workspaces/ui/panel-views.testkit.ts'
import { setRepo } from '../../workspaces/ui/workspace.controller.ts'

const A = '/work/a'
const B = '/work/b'

/** One staged file, so that Commit can be pressed. */
const oneStaged = {
  files: [{ path: 'a.txt', kind: 'changed', index: 'M', worktree: '.' }],
  inProgress: null,
  branch: 'main',
  oid: null,
  ahead: 0,
  behind: 0,
}

/** The worker's answers; a test adds its own, which last until the next test. */
const answers: Partial<Record<string, (input: Record<string, unknown>) => unknown>> = {}
const { find, requests, settle } = startPanel(answers)
const box = find('#commitMessage')
const amend = find('#amend')

const switchTo = async (repo: string): Promise<void> => {
  await setRepo(repo)
  await settle()
}

const type = (text: string): void => {
  box.value = text
  box.fire('input')
}

const tickAmend = async (on = true): Promise<void> => {
  amend.checked = on
  amend.fire('change')
  await settle()
}

const startIn = async (repo: string): Promise<void> => {
  for (const name of Object.keys(answers)) delete answers[name]
  answers['git.status'] = () => oneStaged
  answers['git.details'] = (input) => ({ message: `last commit of ${input.repo}`, files: [] })
  for (const other of [A, B]) {
    await switchTo(other)
    type('')
    amend.checked = false
  }
  await switchTo(repo)
  requests.length = 0
}

const commits = (): Record<string, unknown>[] =>
  requests.filter((r) => r.name === 'git.action').map((r) => r.input)

test('a half written message stays with its repository and is there on the way back', async () => {
  await startIn(A)
  type('fix the parser')
  await switchTo(B)
  assert.equal(box.value, '')
  type('update the docs')
  await switchTo(A)
  assert.equal(box.value, 'fix the parser')
  await switchTo(B)
  assert.equal(box.value, 'update the docs')
})

test('Amend is never ticked in the repository the panel moves to', async () => {
  await startIn(A)
  type('better words')
  await tickAmend()
  await switchTo(B)
  assert.equal(amend.checked, false)
  type('a new commit')
  find('#commitBtn').fire('click')
  await settle()
  assert.deepEqual(
    commits().map((c) => [c.repo, c.message, c.amend]),
    [[B, 'a new commit', false]],
  )
  await switchTo(A)
  assert.deepEqual([box.value, amend.checked], ['better words', false])
})

test('the message Amend filled in is not a draft, unless it was edited', async () => {
  await startIn(A)
  await tickAmend()
  assert.equal(box.value, `last commit of ${A}`)
  await switchTo(B)
  assert.equal(box.value, '')
  await switchTo(A)
  assert.equal(box.value, '')

  await tickAmend()
  type(`last commit of ${A}, reworded`)
  await switchTo(B)
  await switchTo(A)
  assert.equal(box.value, `last commit of ${A}, reworded`)
})

test('the last message of one repository is not filled in for another', async () => {
  await startIn(A)
  let tell: (details: unknown) => void = () => {}
  answers['git.details'] = () => new Promise((resolve) => (tell = resolve))
  await tickAmend()
  await switchTo(B)
  tell({ message: `last commit of ${A}`, files: [] })
  await settle()
  assert.equal(box.value, '')
})

test('a commit that ends after the panel moved on leaves the other message alone', async () => {
  for (const outcome of ['done', 'failed']) {
    await startIn(A)
    let end: () => void = () => {}
    answers['git.action'] = () =>
      new Promise((resolve, reject) => {
        end = () =>
          outcome === 'done' ? resolve({ output: '' }) : reject(new Error('hook said no'))
      })
    type('fix the parser')
    find('#commitBtn').fire('click')
    await settle()
    assert.equal(commits()[0].repo, A)
    await switchTo(B)
    type('update the docs')
    end()
    await settle()
    assert.equal(box.value, 'update the docs')
    await switchTo(A)
    // Committed: there is nothing left to write. Refused: the words are still wanted.
    assert.equal(box.value, outcome === 'done' ? '' : 'fix the parser')
  }
})
