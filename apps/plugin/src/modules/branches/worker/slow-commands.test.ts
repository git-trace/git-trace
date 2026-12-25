// Fetch, pull and push from the command palette when git takes longer than the host waits for a command:
// the answer says that it is still running, and the panel learns how it ends. The clock runs faster.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as entry from '../../../worker.ts'

/** Turns the 25 seconds the worker has for an answer into half a second. */
const SPEED = 50

const realTimeout = globalThis.setTimeout
Object.assign(globalThis, {
  setTimeout: (fn: () => void, ms = 0) => realTimeout(fn, ms / SPEED),
})
const wait = (ms: number): Promise<void> => new Promise((done) => realTimeout(done, ms))

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

const root = mkdtempSync(path.join(tmpdir(), 'trace-commands-'))
const at = (...parts: string[]): string => path.join(root, ...parts)

/** A repository with one commit that its remote does not have yet. */
const makeRepo = (name: string): string => {
  const [origin, repo] = [at(`${name}.git`), at(name)]
  git(root, 'init', '-q', '--bare', '-b', 'main', origin)
  git(root, 'clone', '-q', origin, repo)
  git(repo, 'config', 'user.email', 'dev@example.test')
  git(repo, 'config', 'user.name', 'Dev')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'first')
  git(repo, 'push', '-q', '-u', 'origin', 'main')
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'mine')
  return repo
}

const [slow, quick] = ['slow', 'quick'].map(makeRepo)
const focusOn = (repo: string) => ({
  workspaceId: path.basename(repo),
  branch: 'main',
  displayName: path.basename(repo),
  terminals: [],
})
const workspaces = [slow, quick].map((repo) => ({
  id: path.basename(repo),
  kind: 'worktree',
  name: path.basename(repo),
  path: repo,
  branch: 'main',
  hostId: null,
}))
const worker = await mountWorker(entry, {
  host: mockHost({
    results: {
      'workspace.list': { workspaces, truncated: false },
      'workspace.readContext': focusOn(slow),
      'statusBar.update': { ok: true },
    },
  }),
})

const jobs = async () => (await worker.request('git.jobs')).jobs

const ended = async () => {
  for (let turn = 0; turn < 100; turn++) {
    const list = await jobs()
    if (list.every((job) => job.state !== 'running')) return list
    await wait(100)
  }
  return assert.fail('a write never ended')
}

/** Stages a new file and commits it, as the panel does. */
const commitAsUsual = async (name: string): Promise<void> => {
  writeFileSync(path.join(slow, name), `${name}\n`)
  const inSlow = { repo: slow }
  await worker.request('git.action', { ...inSlow, op: 'stageAll' })
  const commit = { op: 'commit', message: name, amend: false, all: false } as const
  assert.equal((await worker.request('git.action', { ...inSlow, ...commit })).job, null)
  assert.equal(git(slow, 'log', '-1', '--format=%s'), `${name}\n`)
}

const slowFetches = (): string => {
  const started = at('started')
  rmSync(started, { force: true })
  git(slow, 'config', 'remote.origin.uploadpack', `touch '${started}'; sleep 1.5; git-upload-pack`)
  return started
}

const running = async (): Promise<string[]> =>
  (await jobs()).filter((job) => job.state === 'running').map((job) => job.op)

test('a push that takes long is answered in time, and the panel learns how it ended', async () => {
  const hook = at('slow.git', 'hooks', 'pre-receive')
  writeFileSync(hook, '#!/bin/sh\nsleep 1.5\n')
  chmodSync(hook, 0o755)
  const said = await worker.command('gittrace.push')
  assert.match(
    String(said),
    /^Push is still running; the Git panel says how it ends\. To stop it, /,
  )
  assert.match(String(await worker.command('gittrace.push')), /Push is still running in this/)
  await commitAsUsual('during-push').finally(ended)
  const [job, ...more] = await ended()
  assert.deepEqual([job.op, job.repo, job.state, more.length], ['push', slow, 'done', 0])
  assert.equal(git(at('slow.git'), 'log', '-1', '--format=%s', 'main'), 'mine\n')
  rmSync(hook, { force: true })
})

test('work goes on in a repository while it is being fetched, from the palette or the panel', async () => {
  const fetches = {
    palette: () => worker.command('gittrace.fetch'),
    panel: () => worker.request('git.action', { repo: slow, op: 'fetch' }),
  }
  for (const [from, fetch] of Object.entries(fetches)) {
    const started = slowFetches()
    const fetched = fetch()
    for (let turn = 0; turn < 100 && !existsSync(started); turn++) await wait(20)
    await commitAsUsual(`during-${from}`)
    const branch = { op: 'createBranch', name: `from-${from}`, checkout: true } as const
    await worker.request('git.action', { repo: slow, ...branch })
    await worker.request('git.action', { repo: slow, op: 'push', branch: `from-${from}` })
    assert.equal(
      git(at('slow.git'), 'log', '-1', '--format=%s', `from-${from}`),
      `during-${from}\n`,
    )
    const again = worker.request('git.action', { repo: slow, op: 'fetch' })
    await assert.rejects(again, /Fetch is still running in this repository/)
    assert.deepEqual(await running(), ['fetch'])
    await fetched
    await ended()
  }
})

test('a fetch that takes long does not hold up one in another repository', async () => {
  const started = slowFetches()
  try {
    assert.match(String(await worker.command('gittrace.fetch')), /^Fetch is still running/)
    assert.equal(existsSync(started), true)
    await worker.emit('workspace.changed', { context: focusOn(quick) })
    assert.equal(await worker.command('gittrace.fetch'), 'Fetched all remotes')
    const [job] = await jobs()
    assert.deepEqual([job.op, job.repo, job.state], ['fetch', slow, 'running'])
    assert.equal((await ended())[0].state, 'done')
  } finally {
    // The last test: the worker's timers would keep the process alive.
    await worker.deactivate()
    rmSync(root, { recursive: true, force: true })
  }
})
