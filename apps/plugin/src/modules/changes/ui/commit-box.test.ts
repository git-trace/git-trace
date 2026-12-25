// The commit box when the panel moves to another repository: a message belongs to the repository it
// was written in, and Amend never applies to one the person did not tick it for.
import { assert, test } from 'orca/testing'
import { slowWorker, startPanel } from '../../workspaces/ui/panel-views.testkit.ts'
import { refreshAll, setRepo } from '../../workspaces/ui/workspace.controller.ts'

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
const { find, requests, settle, emit } = startPanel(answers)
const made: ReturnType<typeof find>[] = []
const page = document as unknown as { createElement: () => ReturnType<typeof find> }
const { createElement } = page
page.createElement = () => {
  const el = createElement()
  made.push(el)
  return el
}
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

/** Titles of the toasts shown since the last call. */
const toasts = (): string[] => {
  const titles = made.map((el) => /c-toast_title">([^<]*)</.exec(el.innerHTML)?.[1] ?? '')
  made.length = 0
  return titles.filter(Boolean)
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

const commitAndPush = async (message: string): Promise<void> => {
  type(message)
  made.length = 0
  find('#commitPushBtn').fire('click')
  await settle()
}
const ops = (): unknown[][] => commits().map((c) => [c.op, c.repo])

test('Commit and push are two requests, so neither uses up the time of the other', async () => {
  await startIn(A)
  await commitAndPush('fix the parser')
  assert.deepEqual(ops(), [
    ['commit', A],
    ['push', A],
  ])
  assert.equal('push' in commits()[0], false)
  assert.equal(box.value, '')
  assert.deepEqual(toasts(), ['Committed and pushed'])
  // Read once, after the push: an earlier read would still count its commits as not pushed.
  const order = requests.map((r) => r.input.op ?? r.name)
  assert.ok(order.indexOf('git.branches') > order.indexOf('push'), order.join(' '))
})

test('a push that fails after the commit is not called a failed commit', async () => {
  await startIn(A)
  answers['git.action'] = ({ op }) => {
    if (op === 'push') throw new Error('The request took too long')
    return { output: '' }
  }
  await commitAndPush('fix the parser')
  assert.deepEqual(toasts(), ['Committed, but push failed'])
  // The commit exists: the message is done with, and pressing the button again must not repeat it.
  assert.equal(box.value, '')
})

test('a push that is refused because an earlier one is at work is not passed over', async () => {
  await startIn(A)
  answers['git.action'] = ({ op }) => {
    if (op === 'commit') return { output: '', job: null }
    throw Object.assign(new Error('Push is still running'), { code: 'conflict' })
  }
  await commitAndPush('fix the parser')
  assert.deepEqual(toasts(), ['Another Git action is running', 'Committed, not pushed'])
  assert.equal(box.value, '')
})

test('nothing is pushed when the commit fails', async () => {
  await startIn(A)
  answers['git.action'] = () => {
    throw new Error('hook said no')
  }
  await commitAndPush('fix the parser')
  assert.deepEqual(ops(), [['commit', A]])
  assert.deepEqual(toasts(), ['Commit failed'])
  assert.equal(box.value, 'fix the parser')
})

test('a commit that takes too long is not pushed, however it ends, and that is said', async () => {
  for (const ending of ['done', 'failed'] as const) {
    await startIn(A)
    const worker = slowWorker(answers, emit)
    await commitAndPush('fix the parser')
    assert.deepEqual(toasts(), ['Commit is still running', 'This commit will not be pushed'])
    // Not made yet: the words are still wanted.
    assert.equal(box.value, 'fix the parser')
    worker.end(ending, ending === 'done' ? '1 file changed' : 'hook said no')
    await settle()
    assert.deepEqual(ops(), [['commit', A]])
    assert.deepEqual(toasts(), [ending === 'done' ? 'Committed, not pushed' : 'Commit failed'])
    assert.equal(box.value, ending === 'done' ? '' : 'fix the parser')
    worker.restart()
  }
})

test('the next message, begun while a commit takes long, is still there once it is made', async () => {
  await startIn(A)
  const worker = slowWorker(answers, emit)
  type('better words')
  await tickAmend()
  find('#commitBtn').fire('click')
  await settle()
  type('update the docs')
  worker.end('done')
  await settle()
  // Amend was for the commit that is made; it would change that one again.
  assert.deepEqual([box.value, amend.checked], ['update the docs', false])
  worker.restart()
})

test('the push after a commit stays with its repository when the panel moves on', async () => {
  await startIn(A)
  let end: () => void = () => {}
  answers['git.action'] = ({ op }) =>
    op === 'commit'
      ? new Promise((resolve) => (end = () => resolve({ output: '' })))
      : { output: '' }
  await commitAndPush('fix the parser')
  await switchTo(B)
  type('update the docs')
  end()
  await settle()
  assert.deepEqual(ops(), [
    ['commit', A],
    ['push', A],
  ])
  assert.equal(box.value, 'update the docs')
})

test('the push after a commit names the branch on show when it was made, not a later one', async () => {
  for (const branch of ['main', null]) {
    await startIn(A)
    const showing = async (name: string | null): Promise<void> => {
      answers['git.status'] = () => ({ ...oneStaged, branch: name })
      await refreshAll()
      await settle()
    }
    await showing(branch)
    requests.length = 0
    let end: () => void = () => {}
    answers['git.action'] = ({ op }) =>
      op === 'commit'
        ? new Promise((resolve) => (end = () => resolve({ output: '' })))
        : { output: '' }
    await commitAndPush('fix the parser')
    await showing('other')
    end()
    await settle()
    assert.deepEqual(
      commits().map((c) => [c.op, c.committedOn]),
      [
        ['commit', undefined],
        // Without a branch there is nothing to push, also when one was checked out meanwhile.
        ['push', branch ?? ''],
      ],
    )
  }
})
