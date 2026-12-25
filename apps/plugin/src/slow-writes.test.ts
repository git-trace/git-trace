// Writes that take longer than the panel waits. Each one runs twice, on two equal repositories: through
// the worker, whose answer has to come first, and as a person would run it in a terminal. Afterwards the
// two repositories must be the same. The clock runs faster here, so nobody waits for real minutes.
import { execFileSync, spawn } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { GitAction } from '#src/core/shared/action.types.ts'
import type { Job } from '#src/core/shared/job.types.ts'
import * as entry from './worker.ts'

/** Turns the 110 seconds the worker has for an answer into two. */
const SPEED = 55
/** Longer than that, for the hook or filter of each case. */
const SLOW = 'sleep 4'

const realTimeout = globalThis.setTimeout
Object.assign(globalThis, {
  setTimeout: (fn: () => void, ms = 0) => realTimeout(fn, ms / SPEED),
})
const wait = (ms: number): Promise<void> => new Promise((done) => realTimeout(done, ms))

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

const write = (repo: string, files: Record<string, string>): void => {
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(repo, name), text)
}

const commit = (repo: string, files: Record<string, string>, subject: string): void => {
  write(repo, files)
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', subject)
}

const hook = (gitDir: string, name: string, ...lines: string[]): void => {
  const file = path.join(gitDir, 'hooks', name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, ['#!/bin/sh', ...lines, ''].join('\n'))
  chmodSync(file, 0o755)
}

const identify = (repo: string): void => {
  git(repo, 'config', 'user.email', 'dev@example.test')
  git(repo, 'config', 'user.name', 'Dev')
}

/** `repo` with its remote beside it, which has a commit that is not here yet. */
const behind = (root: string): string => {
  const [origin, other, repo] = ['origin.git', 'other', 'repo'].map((n) => path.join(root, n))
  git(root, 'init', '-q', '--bare', '-b', 'main', origin)
  git(root, 'init', '-q', '-b', 'main', other)
  identify(other)
  const attributes = 'a.txt filter=slow\n'
  commit(other, { 'a.txt': 'one\n', 'note.md': 'note\n', '.gitattributes': attributes }, 'first')
  git(other, 'remote', 'add', 'origin', origin)
  git(other, 'push', '-q', '-u', 'origin', 'main')
  git(root, 'clone', '-q', origin, repo)
  identify(repo)
  commit(other, { 'a.txt': 'two\n' }, 'second')
  git(other, 'push', '-q')
  return repo
}

const alone = (root: string): string => {
  const repo = path.join(root, 'repo')
  git(root, 'init', '-q', '-b', 'main', repo)
  identify(repo)
  commit(repo, { 'a.txt': 'one\n', 'note.md': 'note\n' }, 'first')
  return repo
}

const UNCOMMITTED = 'note\nnot committed yet\n'

type Case = {
  /** Makes the repository in an empty folder. */
  prepare: (root: string) => string
  action: GitAction
  /** The same in a terminal. */
  terminal: string[]
  ends: Job['state']
  /** What must be true of the repository, so that two equal wrecks do not pass. */
  check: (repo: string, root: string, job: Job) => void
}

const headOf = (repo: string): string => git(repo, 'log', '-1', '--format=%s').trim()
const read = (repo: string, name: string): string => readFileSync(path.join(repo, name), 'utf8')

const CASES: Record<string, Case> = {
  'a pull that puts changes aside, with a slow filter on the files it checks out,': {
    prepare: (root) => {
      const repo = behind(root)
      git(repo, 'config', 'filter.slow.clean', 'cat')
      git(repo, 'config', 'filter.slow.smudge', `${SLOW}; cat`)
      write(repo, { 'note.md': UNCOMMITTED })
      return repo
    },
    action: { op: 'pull', rebase: true },
    terminal: ['pull', '--rebase', '--autostash'],
    ends: 'done',
    check: (repo) => {
      assert.equal(headOf(repo), 'second')
      assert.equal(read(repo, 'note.md'), UNCOMMITTED)
    },
  },
  'a pull that puts changes aside, with a slow pre-rebase hook,': {
    prepare: (root) => {
      const repo = behind(root)
      commit(repo, { 'mine.txt': 'mine\n' }, 'mine')
      write(repo, { 'note.md': UNCOMMITTED })
      hook(path.join(repo, '.git'), 'pre-rebase', SLOW, 'echo checked')
      return repo
    },
    action: { op: 'pull', rebase: true },
    terminal: ['pull', '--rebase', '--autostash'],
    ends: 'done',
    check: (repo) => {
      assert.equal(git(repo, 'log', '--format=%s'), 'mine\nsecond\nfirst\n')
      assert.equal(read(repo, 'note.md'), UNCOMMITTED)
    },
  },
  'a commit with a slow filter that is not required': {
    prepare: (root) => {
      const repo = alone(root)
      git(repo, 'config', 'filter.slow.clean', `${SLOW}; tr a-z A-Z`)
      write(repo, { '.gitattributes': 'a.txt filter=slow\n' })
      git(repo, 'add', '.gitattributes')
      write(repo, { 'a.txt': 'changed\n' })
      return repo
    },
    action: { op: 'commit', message: 'filtered', amend: false, all: true },
    terminal: ['commit', '-a', '-m', 'filtered'],
    ends: 'done',
    check: (repo) => assert.equal(git(repo, 'show', 'HEAD:a.txt'), 'CHANGED\n'),
  },
  'a commit that its hook refuses, a hook that would say yes when it is stopped,': {
    prepare: (root) => {
      const repo = alone(root)
      const lines = ['trap "exit 0" TERM INT', SLOW, 'echo no >&2', 'exit 1']
      hook(path.join(repo, '.git'), 'pre-commit', ...lines)
      write(repo, { 'a.txt': 'broken\n' })
      git(repo, 'add', '-A')
      return repo
    },
    action: { op: 'commit', message: 'broken', amend: false, all: false },
    terminal: ['commit', '-m', 'broken'],
    ends: 'failed',
    check: (repo, _root, job) => {
      assert.equal(headOf(repo), 'first')
      assert.equal(job.text, 'no')
    },
  },
  'a merge with a slow hook': {
    prepare: (root) => {
      const repo = alone(root)
      git(repo, 'checkout', '-q', '-b', 'topic')
      commit(repo, { 'topic.txt': 'topic\n' }, 'topic')
      git(repo, 'checkout', '-q', 'main')
      commit(repo, { 'main.txt': 'main\n' }, 'main')
      hook(path.join(repo, '.git'), 'pre-merge-commit', SLOW)
      return repo
    },
    action: { op: 'merge', ref: 'topic' },
    terminal: ['merge', '--no-edit', 'topic'],
    ends: 'done',
    check: (repo) => assert.equal(headOf(repo), "Merge branch 'topic'"),
  },
  'a push with a slow hook on the server': {
    prepare: (root) => {
      const repo = behind(root)
      git(repo, 'pull', '-q', '--ff-only')
      commit(repo, { 'mine.txt': 'mine\n' }, 'mine')
      hook(path.join(root, 'origin.git'), 'pre-receive', SLOW)
      return repo
    },
    action: { op: 'push' },
    terminal: ['push'],
    ends: 'done',
    check: (_repo, root) => assert.equal(headOf(path.join(root, 'origin.git')), 'mine'),
  },
}

/** Everything that tells two repositories apart, except hashes that hold the time of a commit. */
const pictureOf = (repo: string): object => ({
  log: git(repo, 'log', '--format=%s %T %D'),
  status: git(repo, 'status', '--porcelain', '--branch'),
  stashes: git(repo, 'stash', 'list'),
  // What a merge, a rebase or a lock leaves in the Git folder shows here.
  marks: readdirSync(path.join(repo, '.git')).sort(),
})

// One worker for all of them, as in the app: only the repository keeps the writes apart.
const worker = await mountWorker(entry, {
  host: mockHost({
    results: {
      'workspace.list': { workspaces: [], truncated: false },
      'workspace.readContext': null,
      'statusBar.update': { ok: true },
    },
  }),
})

const jobsOf = (jobs: Job[], repo: string): Job[] => jobs.filter((job) => job.repo === repo)

/** Waits, for half a minute at most, until the write in `repo` has ended; returns its jobs. */
const settled = async (repo: string): Promise<Job[]> => {
  for (let turn = 0; turn < 300; turn++) {
    const jobs = jobsOf((await worker.request('git.jobs')).jobs, repo)
    if (jobs.every((job) => job.state !== 'running')) return jobs
    await wait(100)
  }
  return assert.fail('a write never ended')
}

const inTerminal = (cwd: string, args: string[]): Promise<void> =>
  new Promise((done) => {
    const env = { ...process.env, GIT_EDITOR: 'true' }
    const proc = spawn('git', args, { cwd, env, stdio: ['ignore', 'ignore', 'ignore'] })
    proc.on('close', () => done())
  })

const newFolder = (): string => mkdtempSync(path.join(tmpdir(), 'trace-slow-'))

const compare = async (
  { action, terminal, ends, check }: Case,
  roots: string[],
  [repo, twin]: string[],
): Promise<void> => {
  try {
    const byHand = inTerminal(twin, terminal)
    const answer = await worker.request('git.action', { repo, ...action })
    assert.ok(answer.job, 'the answer should have come while git was still running')
    assert.match(answer.output, /kill -INT -\d+/)
    // One write at a time: this one would work on a half-made state. A push holds up only a push.
    const next: GitAction = action.op === 'push' ? { op: 'push' } : { op: 'stageAll' }
    await assert.rejects(
      worker.request('git.action', { repo, ...next }),
      (err: unknown) => (err as { code: string }).code === 'conflict',
    )
    const [job, ...more] = await settled(repo)
    await byHand
    assert.deepEqual([job.id, job.state, more.length], [answer.job, ends, 0], job.text)
    assert.deepEqual(pictureOf(repo), pictureOf(twin))
    check(repo, roots[0], job)
    // The panels were told, so that they read the repository again and say how it ended.
    const told = worker.posts.filter((p) => p.event === 'jobs.changed')
    const lists = told.map((p) => jobsOf((p.payload as { jobs: Job[] }).jobs, repo))
    assert.deepEqual(lists.at(-1), [job])
    assert.ok(lists.some(([first]) => first?.state === 'running'))
    const changes = worker.posts.filter((p) => p.event === 'repo.changed')
    assert.ok(changes.some((p) => (p.payload as { repo: string }).repo === repo))
  } finally {
    for (const root of roots) rmSync(root, { recursive: true, force: true })
  }
}

// All of them at once: most of the time each only sleeps. The repositories are made before the first one
// starts, because that holds everything up here, the clock of the answers too.
const prepared = Object.entries(CASES).map(([name, one]) => {
  const roots = [newFolder(), newFolder()]
  return { name, one, roots, repos: roots.map(one.prepare) }
})
const outcomes = prepared.map(({ name, one, roots, repos }) => {
  const outcome = compare(one, roots, repos).then(
    () => null,
    (err: unknown) => err,
  )
  void test(`${name} goes on after the answer and ends as in a terminal`, async () => {
    const err = await outcome
    if (err) throw err
  })
  return outcome
})
void Promise.all(outcomes).then(() => worker.deactivate())
