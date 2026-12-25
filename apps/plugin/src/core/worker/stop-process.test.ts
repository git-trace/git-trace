// A git command that runs out of time is over when the panel is told so: its hooks and the git commands
// it started end with it, nothing else does, and the repository is left in a state git can go on from.
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { GitAction } from '#src/core/shared/action.types.ts'
import {
  commitFile,
  ctx,
  remoteSubjects,
  run,
  type Sandbox,
  withRemote,
} from '../../modules/branches/worker/remote-sandbox.testkit.ts'
import { runAction } from './action-dispatch.ts'
import { runGit } from './git-runner.ts'
import { helpersBelow } from './stop-process.ts'

/** A write is out of time this soon here; shorter waits, such as those of stopping it, are kept. */
const LIMIT_MS = 600

const outOfTime = async (repo: string, action: GitAction): Promise<string> => {
  const real = globalThis.setTimeout
  const soon = (fn: () => void, ms = 0) => real(fn, ms > 50_000 ? LIMIT_MS : ms)
  Object.assign(globalThis, { setTimeout: soon })
  try {
    return await runAction(repo, action, ctx)
  } finally {
    Object.assign(globalThis, { setTimeout: real })
  }
}

const inGitDir = (repo: string, ...names: string[]): string => path.join(repo, '.git', ...names)
const has = (repo: string, name: string): boolean => existsSync(inGitDir(repo, name))
const head = (repo: string): string => run(repo, 'log', '-1', '--format=%s').trim()

const writeScript = (file: string, ...lines: string[]): void => {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, ['#!/bin/sh', ...lines].join('\n') + '\n')
  chmodSync(file, 0o755)
}

const NOTE_PIDS = 'sleep 30 & echo $PPID $$ $! > "$(git rev-parse --git-common-dir)/pids"'

/** A hook that takes far too long. It notes the processes at work: git, itself and its child. */
const slowHook = (repo: string, name: string, first = ''): void =>
  writeScript(inGitDir(repo, 'hooks', name), first, NOTE_PIDS, 'wait')

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    // A process that ended stays in the list until its parent takes notice.
    return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, 'utf8'))
  } catch {
    return false
  }
}

const stillRunning = (repo: string, gitDir = inGitDir(repo)): number[] =>
  readFileSync(path.join(gitDir, 'pids'), 'utf8').trim().split(/\s+/).map(Number).filter(isAlive)

/** main and origin/main each have a commit of their own. */
const diverge = ({ repo, other }: Sandbox): void => {
  commitFile(other, 'theirs')
  run(other, 'push', '-q', 'origin', 'main')
  commitFile(repo, 'mine')
}

const TIMED_OUT = /timed out after .*may be done already.*before you try again/s

test('a merge whose hook takes too long ends there and can be aborted', async () => {
  await withRemote(async ({ repo }) => {
    run(repo, 'branch', 'topic')
    commitFile(repo, 'mine')
    run(repo, 'checkout', '-q', 'topic')
    commitFile(repo, 'topic')
    run(repo, 'checkout', '-q', 'main')
    slowHook(repo, 'pre-merge-commit')
    await assert.rejects(outOfTime(repo, { op: 'merge', ref: 'topic' }), TIMED_OUT)
    assert.deepEqual(stillRunning(repo), [])
    assert.equal(head(repo), 'mine')
    assert.equal(has(repo, 'index.lock'), false)
    // Not a pile of staged changes that nobody can tell from their own.
    assert.equal(has(repo, 'MERGE_HEAD'), true)
    run(repo, 'merge', '--abort')
    assert.equal(run(repo, 'status', '--porcelain'), '')
  })
})

test('a pull whose hook takes too long makes no merge commit afterwards', async () => {
  await withRemote(async (sandbox) => {
    const { repo } = sandbox
    diverge(sandbox)
    slowHook(repo, 'pre-merge-commit')
    await assert.rejects(outOfTime(repo, { op: 'pull' }), TIMED_OUT)
    assert.deepEqual(stillRunning(repo), [])
    assert.equal(head(repo), 'mine')
  })
})

test('a push whose hook takes too long sends nothing afterwards', async () => {
  await withRemote(async ({ repo, root }) => {
    commitFile(repo, 'mine')
    slowHook(repo, 'pre-push')
    await assert.rejects(outOfTime(repo, { op: 'push' }), TIMED_OUT)
    assert.deepEqual(stillRunning(repo), [])
    assert.deepEqual(remoteSubjects(root, 'main'), ['base'])
  })
})

/** The repository with a change to commit. */
const withChange = (body: (sandbox: Sandbox) => Promise<void>): Promise<void> =>
  withRemote(async (sandbox) => {
    writeFileSync(path.join(sandbox.repo, 'base.txt'), 'changed\n')
    await body(sandbox)
  })
test('a push that a hook of a remote on this machine holds up is not taken afterwards', async () => {
  await withRemote(async ({ repo, root }) => {
    const origin = path.join(root, 'origin.git')
    commitFile(repo, 'mine')
    writeScript(path.join(origin, 'hooks', 'pre-receive'), NOTE_PIDS, 'wait')
    await assert.rejects(outOfTime(repo, { op: 'push' }), TIMED_OUT)
    assert.deepEqual(stillRunning(repo, origin), [])
    assert.deepEqual(remoteSubjects(root, 'main'), ['base'])
  })
})

const commitAll: GitAction = { op: 'commit', message: 'x', amend: false, all: true }

test('a commit whose hook will not stop is ended all the same, without a lock left', async () => {
  await withChange(async ({ repo }) => {
    slowHook(repo, 'pre-commit', "trap '' TERM")
    await assert.rejects(outOfTime(repo, commitAll), TIMED_OUT)
    assert.deepEqual(stillRunning(repo), [])
    assert.equal(head(repo), 'base')
    assert.equal(has(repo, 'index.lock'), false)
  })
})

test('a commit that was made before its hook ran out of time is reported as made', async () => {
  await withChange(async ({ repo }) => {
    slowHook(repo, 'post-commit')
    await outOfTime(repo, commitAll)
    assert.deepEqual(stillRunning(repo), [])
    assert.equal(head(repo), 'x')
  })
})

test('a process started next to the command is left alone', async () => {
  await withChange(async ({ repo }) => {
    const bystander = spawn('sleep', ['30'], {})
    try {
      slowHook(repo, 'pre-commit')
      await assert.rejects(outOfTime(repo, commitAll), TIMED_OUT)
      assert.equal(isAlive(bystander.pid as number), true)
    } finally {
      bystander.kill()
    }
  })
})

test('a job that a hook left in the background goes on, and the commit counts as done', async () => {
  await withChange(async ({ repo }) => {
    writeScript(inGitDir(repo, 'hooks', 'post-commit'), NOTE_PIDS)
    await outOfTime(repo, commitAll)
    assert.equal(head(repo), 'x')
    const jobs = stillRunning(repo)
    assert.equal(jobs.length, 1)
    process.kill(jobs[0])
  })
})

test('a read that runs out of time gives no answer, and is not said to have done anything', async () => {
  await withRemote(async ({ repo }) => {
    // Being stopped, it exits with a code that would otherwise mean "found nothing".
    const nap = "alias.nap=!trap 'exit 1' TERM; sleep 30 & wait"
    const read = runGit(repo, ['-c', nap, 'nap'], { timeoutMs: 300, okExitCodes: [0, 1] })
    await assert.rejects(read, /git nap timed out after \d+ s$/)
  })
})

test('the helpers of a command are what git started that is not git, with all below them', () => {
  const listing = `
    1     0 /sbin/init
   10     1 node
   20    10 git
   21    20 /usr/lib/git-core/git
   22    21 pre-commit
   23    22 git
   24    23 sleep
   25    21 git-remote-http
   26    20 ssh
   30    10 git
   31    30 pre-push
   40     1 sleep
`
  assert.deepEqual(helpersBelow(20, listing), [22, 23, 24, 26])
  assert.deepEqual(helpersBelow(40, listing), [])
  assert.deepEqual(helpersBelow(20, ''), [])
})

/** Runs `body` as if on `platform`, where `programs` (shell scripts by name) are found first. */
const onPlatform = async (
  platform: string,
  dir: string,
  programs: Record<string, string>,
  body: () => Promise<void>,
): Promise<void> => {
  for (const [name, script] of Object.entries(programs)) writeScript(path.join(dir, name), script)
  const { platform: real, env } = process
  const before = env.PATH
  Object.defineProperty(process, 'platform', { value: platform })
  env.PATH = `${dir}:${before}`
  try {
    await body()
  } finally {
    Object.defineProperty(process, 'platform', { value: real })
    env.PATH = before
  }
}

test('where processes cannot be listed the command and its hook are asked to end together', async () => {
  await withChange(async ({ repo, root }) => {
    const asked = path.join(root, 'asked')
    slowHook(repo, 'pre-commit', `trap "echo > '${asked}'; exit 1" TERM`)
    await onPlatform(process.platform, root, { ps: 'exit 1' }, () =>
      assert.rejects(outOfTime(repo, commitAll), TIMED_OUT),
    )
    assert.equal(existsSync(asked), true)
    assert.deepEqual(stillRunning(repo), [])
    assert.equal(has(repo, 'index.lock'), false)
  })
})

test('on Windows taskkill ends the command with its tree, and only that', async () => {
  await withRemote(async ({ repo, root }) => {
    const log = path.join(root, 'taskkill.log')
    await onPlatform('win32', root, { taskkill: `echo "$@" > '${log}'; kill "$2"` }, async () => {
      const nap = runGit(repo, ['-c', 'alias.nap=!sleep 1', 'nap'], { timeoutMs: 200 })
      await assert.rejects(nap, /timed out/)
    })
    assert.match(readFileSync(log, 'utf8'), /^\/pid \d+ \/t \/f\n$/i)
  })
})

test('inside a WSL distro git gets its limit there, because ending wsl.exe would not end it', async () => {
  await withChange(async ({ repo, root }) => {
    slowHook(repo, 'pre-commit')
    // Stands in for wsl.exe: runs what follows --exec in the repository.
    const wsl = `cd '${repo}'; while [ "$1" != --exec ]; do shift; done; shift; exec "$@"`
    await onPlatform('win32', root, { 'wsl.exe': wsl }, async () => {
      const share = '\\\\wsl.localhost\\Debian\\work\\app'
      const commit = runGit(share, ['commit', '-qam', 'x'], { timeoutMs: 1000 })
      await assert.rejects(commit, /timed out after 1 s/)
      assert.equal(await runGit(share, ['log', '-1', '--format=%s']), 'base\n')
    })
    assert.deepEqual(stillRunning(repo), [])
    assert.equal(has(repo, 'index.lock'), false)
  })
})
