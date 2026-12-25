// How long the worker lets a git write run. Commands that make commits run the project's hooks, which
// may lint or test for a minute or more; fetch, pull and push depend on the network. All of them must end
// before the panel stops waiting. The clock runs faster here, so nobody waits for real minutes.
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { GitAction } from '#src/core/shared/action.types.ts'
import { withRemote } from '../../modules/branches/worker/remote-sandbox.testkit.ts'
import { runAction } from './action-dispatch.ts'

const SPEED = 40
/** How long the panel waits for a write; the worker must have answered by then. */
const PANEL_WAIT_MS = 120_000

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

const commitFile = (repo: string, name: string, text: string): void => {
  writeFileSync(path.join(repo, name), text)
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', `${name}: ${text}`)
}

/** main and topic each have a commit of their own; `clash` makes both change the same file. */
const twoBranches = (clash = false): string => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-hooks-'))
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'dev@example.test')
  git(repo, 'config', 'user.name', 'Dev')
  commitFile(repo, 'base.txt', 'base')
  git(repo, 'checkout', '-q', '-b', 'topic')
  commitFile(repo, clash ? 'same.txt' : 'topic.txt', 'topic')
  git(repo, 'checkout', '-q', 'main')
  commitFile(repo, clash ? 'same.txt' : 'main.txt', 'main')
  return repo
}

/** Stops `command` on the clash and settles the file, so that only finishing it is left. */
const stopped = (...command: string[]): string => {
  const repo = twoBranches(true)
  assert.throws(() => git(repo, ...command))
  writeFileSync(path.join(repo, 'same.txt'), 'both')
  git(repo, 'add', '-A')
  return repo
}

const staged = (): string => {
  const repo = twoBranches()
  writeFileSync(path.join(repo, 'new.txt'), 'new')
  git(repo, 'add', '-A')
  return repo
}

const run = (repo: string, action: GitAction): Promise<string> =>
  runAction(repo, action, { pullMode: async () => 'merge' })

/** Runs `body` with the clock sped up; returns the longest wait it asked for, in unscaled time. */
const withFastClock = async (body: () => Promise<unknown>): Promise<number> => {
  const real = globalThis.setTimeout
  let longest = 0
  const fast = (fn: () => void, ms = 0) => {
    longest = Math.max(longest, ms)
    return real(fn, ms / SPEED)
  }
  Object.assign(globalThis, { setTimeout: fast })
  try {
    await body()
  } finally {
    Object.assign(globalThis, { setTimeout: real })
  }
  return longest
}

test('a commit whose hook takes 80 seconds is not given up on', async () => {
  const repo = staged()
  try {
    const hooks = path.join(repo, '.git', 'hooks')
    mkdirSync(hooks, { recursive: true })
    writeFileSync(path.join(hooks, 'pre-commit'), `#!/bin/sh\nsleep ${80 / SPEED}\n`)
    chmodSync(path.join(hooks, 'pre-commit'), 0o755)
    await withFastClock(() =>
      run(repo, { op: 'commit', message: 'slow hook', amend: false, all: false }),
    )
    assert.equal(git(repo, 'log', '-1', '--format=%s').trim(), 'slow hook')
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

/** The commands that get much less time than the panel waits, or more. */
const outOfRange = (waits: Record<string, number>): [string, number][] =>
  Object.entries(waits).filter(([, ms]) => ms < 100_000 || ms >= PANEL_WAIT_MS)

const topicTip = (repo: string): string => git(repo, 'rev-parse', 'topic').trim()

const WRITES: [string, () => string, (repo: string) => GitAction][] = [
  ['commit', staged, () => ({ op: 'commit', message: 'x', amend: false, all: false })],
  ['commit of a merge', () => stopped('merge', 'topic'), () => ({ op: 'commitMerge' })],
  [
    'continue',
    () => stopped('cherry-pick', 'topic'),
    () => ({ op: 'continue', what: 'cherry-pick' }),
  ],
  ['skip', () => stopped('rebase', 'topic'), () => ({ op: 'skip', what: 'rebase' })],
  ['merge', twoBranches, () => ({ op: 'merge', ref: 'topic' })],
  ['rebase', twoBranches, () => ({ op: 'rebase', ref: 'topic' })],
  ['cherry-pick', twoBranches, (repo) => ({ op: 'cherryPick', hash: topicTip(repo) })],
  ['revert', twoBranches, () => ({ op: 'revert', hash: 'HEAD' })],
]

test('every command that makes commits gets nearly as long as the panel waits', async () => {
  const waits: Record<string, number> = {}
  for (const [name, prepare, action] of WRITES) {
    const repo = prepare()
    try {
      waits[name] = await withFastClock(() => run(repo, action(repo)))
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  }
  assert.deepEqual(outOfRange(waits), [])
})

test('fetch, pull and push end before the panel stops waiting, so git says how they went', async () => {
  const waits: Record<string, number> = {}
  await withRemote(async ({ repo }) => {
    git(repo, 'branch', 'other', '--track', 'origin/main')
    git(repo, 'push', '-q', 'origin', 'main:refs/heads/old')
    const actions: GitAction[] = [
      { op: 'fetch' },
      { op: 'pull' },
      { op: 'push' },
      { op: 'updateBranch', branch: 'other' },
      { op: 'deleteBranch', name: 'origin/old', remote: true },
    ]
    for (const action of actions) waits[action.op] = await withFastClock(() => run(repo, action))
  })
  assert.deepEqual(outOfRange(waits), [])
})
