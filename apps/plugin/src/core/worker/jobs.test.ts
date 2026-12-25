// The list of git writes at work: what the one who asked is told, and what is kept for a panel that asks
// later. The work itself is a promise the test ends when it wants to.
import { assert, test } from 'orca/testing'
import type { GitActionOp } from '#src/core/shared/action.types.ts'
import type { Job } from '#src/core/shared/job.types.ts'
import { GitError } from './git-runner.ts'
import { createJobs } from './jobs.ts'

const A = '/work/a'
const B = '/work/b'

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

const work = () => {
  let done: (output: string) => void = () => {}
  let fail: (err: Error) => void = () => {}
  const promise = new Promise<string>((resolve, reject) => {
    done = resolve
    fail = reject
  })
  return { run: () => promise, done, fail }
}

const start = (conflicts = 0) => {
  const told: Job[][] = []
  const jobs = createJobs({
    announce: (list) => void told.push(list),
    stopHint: (repo, op) => `stop ${op} in ${repo}`,
    conflictsAfter: async () => conflicts,
  })
  return { jobs, told }
}

/** The jobs without what differs from run to run. */
const brief = (list: Job[]) => list.map(({ repo, op, state, text }) => ({ repo, op, state, text }))

const SOON = { waitMs: 20 }
const PATIENT = { waitMs: 60_000 }

test('a write that ends in time is answered and leaves nothing behind', async () => {
  const { jobs, told } = start()
  const commit = await jobs.run(A, 'commit', async () => ' one file changed\n', PATIENT)
  assert.deepEqual(commit, { output: 'one file changed', job: null })
  await assert.rejects(
    jobs.run(A, 'commit', async () => Promise.reject(new GitError('hook said no')), PATIENT),
    /hook said no/,
  )
  assert.deepEqual(jobs.list(), [])
  assert.deepEqual(told, [])
})

test('a write that takes longer is answered while it runs, and how it ended is kept', async () => {
  const { jobs, told } = start()
  const pull = work()
  const { output, job } = await jobs.run(A, 'pull', pull.run, SOON)
  assert.equal(output, `stop pull in ${A}`)
  assert.equal(jobs.list()[0].id, job)
  const running = { repo: A, op: 'pull', state: 'running', text: `stop pull in ${A}` }
  assert.deepEqual(brief(jobs.list()), [running])
  pull.done('Fast-forward\n')
  await wait(5)
  const done = { repo: A, op: 'pull', state: 'done', text: 'Fast-forward' }
  assert.deepEqual(brief(jobs.list()), [done])
  assert.deepEqual(told.map(brief), [[running], [done]])
})

test('a late failure is kept with what git said and the conflicts it left', async () => {
  const { jobs } = start(3)
  const merge = work()
  const { job } = await jobs.run(A, 'merge', merge.run, SOON)
  merge.fail(new GitError('Automatic merge failed'))
  await wait(5)
  const [failed] = jobs.list()
  assert.deepEqual(
    [failed.id, failed.state, failed.text, failed.conflicts],
    [job, 'failed', 'Automatic merge failed', 3],
  )
})

test('how it ended is kept too when the panel that asked was closed meanwhile', async () => {
  for (const ending of ['done', 'failed'] as const) {
    const { jobs } = start()
    const push = work()
    const closed = new AbortController()
    const asked = jobs.run(A, 'push', push.run, { ...PATIENT, signal: closed.signal })
    closed.abort()
    if (ending === 'done') push.done('pushed')
    else push.fail(new GitError('rejected'))
    await asked.catch(() => undefined)
    const text = ending === 'done' ? 'pushed' : 'rejected'
    assert.deepEqual(brief(jobs.list()), [{ repo: A, op: 'push', state: ending, text }])
  }
})

test('a repository has one write at a time, and another repository is not held up', async () => {
  const { jobs } = start()
  const commit = work()
  await jobs.run(A, 'commit', commit.run, SOON)
  let ran = false
  const second = async (): Promise<string> => {
    ran = true
    return ''
  }
  await assert.rejects(jobs.run(A, 'stageAll', second, PATIENT), (err: unknown) => {
    const { message, code } = err as GitError
    assert.match(message, /^Commit is still running in this repository/)
    return code === 'conflict'
  })
  assert.equal(ran, false)
  await jobs.run(B, 'stageAll', second, PATIENT)
  assert.equal(ran, true)
  ran = false
  commit.done('')
  await wait(5)
  await jobs.run(A, 'stageAll', second, PATIENT)
  assert.equal(ran, true)
  // What became of the commit is history once the next write has started.
  assert.deepEqual(jobs.list(), [])
})

/** What the worker says to `next` while `atWork` is running. */
const saysTo = async (next: GitActionOp, atWork: GitActionOp): Promise<string> => {
  const { jobs } = start()
  const running = work()
  await jobs.run(A, atWork, running.run, SOON)
  const answer = await jobs
    .run(A, next, async () => 'done', PATIENT)
    .then(
      ({ output }) => output,
      (err: GitError) => err.code,
    )
  running.done('')
  return answer
}

test('a fetch and a push hold up only their own kind, and a push waits for the commit', async () => {
  for (const op of ['stageAll', 'commit', 'checkout', 'pull'] as const) {
    assert.equal(await saysTo(op, 'fetch'), 'done', `${op} during a fetch`)
    assert.equal(await saysTo(op, 'push'), 'done', `${op} during a push`)
    assert.equal(await saysTo('fetch', op), 'done', `a fetch during ${op}`)
    assert.equal(await saysTo('push', op), 'conflict', `a push during ${op}`)
    assert.equal(await saysTo('stageAll', op), 'conflict', `staging during ${op}`)
  }
  assert.equal(await saysTo('push', 'fetch'), 'done')
  assert.equal(await saysTo('fetch', 'push'), 'done')
  assert.equal(await saysTo('fetch', 'fetch'), 'conflict')
  assert.equal(await saysTo('push', 'push'), 'conflict')
})

test('how a push ended is not cleared away by work that went on beside it', async () => {
  const { jobs } = start()
  const push = work()
  await jobs.run(A, 'push', push.run, SOON)
  push.fail(new GitError('rejected'))
  await wait(5)
  await jobs.run(A, 'stageAll', async () => '', PATIENT)
  await jobs.run(A, 'fetch', async () => '', PATIENT)
  assert.deepEqual(brief(jobs.list()), [{ repo: A, op: 'push', state: 'failed', text: 'rejected' }])
  await jobs.run(A, 'push', async () => '', PATIENT)
  assert.deepEqual(jobs.list(), [])
})

test('only a write that has ended can be put away', async () => {
  const { jobs, told } = start()
  const push = work()
  const { job } = await jobs.run(A, 'push', push.run, SOON)
  jobs.seen(String(job))
  assert.equal(jobs.list().length, 1)
  push.done('')
  await wait(5)
  jobs.seen(String(job))
  assert.deepEqual(jobs.list(), [])
  assert.deepEqual(told.at(-1), [])
  jobs.seen('no-such-job')
})

test('a panel that asked for the list hears when a write on it has ended in time', async () => {
  const { jobs, told } = start()
  const commit = work()
  const asked = jobs.run(A, 'commit', commit.run, PATIENT)
  assert.equal(jobs.list()[0].state, 'running')
  commit.done('')
  await asked
  assert.deepEqual(told, [[]])
})
