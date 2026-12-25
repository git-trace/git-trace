// A git action that takes longer than a request may: it is reported by how it really ended, the panel is
// free for other repositories meanwhile, and nothing is said about a repository no longer on show.
import { assert, test } from 'orca/testing'
import { setRepo } from '../../modules/workspaces/ui/workspace.controller.ts'
import { slowWorker, startPanel } from '../../modules/workspaces/ui/panel-views.testkit.ts'
import { state } from '../../shell/panel.store.ts'
import type { FakeElement } from './fake-dom.testkit.ts'
import { act, tryAct } from './git-actions.service.ts'

const A = '/work/a'
const B = '/work/b'

const answers: Parameters<typeof startPanel>[0] = {}
const { requests, settle, emit, writes } = startPanel(answers)

const made: FakeElement[] = []
const page = document as unknown as { createElement: () => FakeElement }
const { createElement } = page
page.createElement = () => {
  const el = createElement()
  made.push(el)
  return el
}

/** Titles of the toasts shown since the last call. */
const toasts = (): string[] => {
  const titles = made.map((el) => /c-toast_title">([^<]*)</.exec(el.innerHTML)?.[1] ?? '')
  made.length = 0
  return titles.filter(Boolean)
}

const startIn = async (repo: string) => {
  const worker = slowWorker(answers, emit)
  worker.restart()
  await setRepo(repo)
  await settle()
  requests.length = 0
  made.length = 0
  return worker
}

/** Starts a pull in the repository on show and lets the worker answer that it is still running. */
const latePull = async () => {
  let outcome: unknown = 'waiting'
  void tryAct('pull', {}).then((done) => (outcome = done))
  await settle()
  assert.deepEqual(toasts(), ['Update is still running'])
  return { outcome: () => outcome }
}

const refreshes = (): number => requests.filter((r) => r.name === 'git.branches').length

test('it is done only once git is, and the views are read again then', async () => {
  const worker = await startIn(A)
  const pull = await latePull()
  assert.equal(pull.outcome(), 'waiting')
  assert.equal(refreshes(), 0)
  worker.end('done', 'Fast-forward')
  await settle()
  assert.equal(pull.outcome(), true)
  assert.deepEqual(toasts(), ['Update done'])
  assert.equal(refreshes(), 1)
})

test('it fails with what git said', async () => {
  const worker = await startIn(A)
  const commit = act('commit', { message: 'x', amend: false, all: false })
  await settle()
  worker.end('failed', 'hook said no')
  await assert.rejects(commit, /^Error: hook said no$/)
  await settle()
  assert.equal(refreshes(), 1)
})

test('a pull that stops on conflicts after a while is a stop, not an error', async () => {
  const worker = await startIn(A)
  const pull = await latePull()
  const files = [{ path: 'a.txt', kind: 'conflict', index: 'U', worktree: 'U' }]
  const status = { files, inProgress: 'merge', branch: 'main', oid: null, ahead: 0, behind: 0 }
  answers['git.status'] = () => status
  worker.end('failed', 'Automatic merge failed', 1)
  await settle()
  delete answers['git.status']
  assert.equal(pull.outcome(), false)
  assert.deepEqual(toasts(), ['Update stopped on 1 conflict'])
})

test('meanwhile the panel can act in another repository, and hears nothing about the first', async () => {
  for (const ending of ['done', 'failed'] as const) {
    const worker = await startIn(A)
    const pull = await latePull()
    assert.equal(state.acting, false)
    await setRepo(B)
    answers['git.action'] = () => ({ output: '', job: null })
    assert.equal(await tryAct('stageAll', {}), true)
    assert.deepEqual(writes(), [
      ['pull', A],
      ['stageAll', B],
    ])
    made.length = 0
    worker.end(ending, 'whatever it was')
    await settle()
    assert.equal(pull.outcome(), ending === 'done')
    // The line under the tabs says it, with the name of the repository.
    assert.deepEqual(toasts(), [])
  }
})

test('a fetch neither waits for another action nor holds one up', async () => {
  await startIn(A)
  const ends: Partial<Record<string, () => void>> = {}
  answers['git.action'] = ({ op }) =>
    new Promise((resolve) => (ends[String(op)] = () => resolve({ output: '', job: null })))
  state.lastOp = ''
  const fetched = tryAct('fetch', {})
  const popped = tryAct('stashPop', {})
  await settle()
  assert.deepEqual(writes(), [
    ['fetch', A],
    ['stashPop', A],
  ])
  ends.fetch?.()
  assert.equal(await fetched, true)
  // The other one is still at work, and what it leaves behind is not put down to the fetch.
  assert.deepEqual([state.acting, state.lastOp], [true, 'stashPop'])
  assert.equal(await tryAct('stageAll', {}), false)
  const again = tryAct('fetch', {})
  await settle()
  ends.fetch?.()
  assert.equal(await again, true)
  ends.stashPop?.()
  assert.equal(await popped, true)
  assert.equal(state.acting, false)
})

test('a write that the worker refuses because of another one is not called a failure', async () => {
  await startIn(A)
  answers['git.action'] = () => {
    throw Object.assign(new Error('Commit is still running'), { code: 'conflict' })
  }
  assert.equal(await tryAct('stageAll', {}), false)
  assert.deepEqual(toasts(), ['Another Git action is running'])
  assert.equal(state.acting, false)
})

test('a worker that was started again does not know how it ended, and that is said', async () => {
  const worker = await startIn(A)
  const push = act('push', {})
  await settle()
  worker.restart()
  await assert.rejects(push, /does not know how this ended/)
})
