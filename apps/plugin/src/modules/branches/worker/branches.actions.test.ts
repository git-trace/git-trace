// Pull and push against real remotes: pulling another branch, a one-off rebase, pushing to a second
// remote, and the remote and branch names the worker refuses.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { BranchAction } from '#src/modules/branches/branches.types.ts'
import { branchActions } from './branches.actions.ts'

const run = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

const ctx = { pullMode: async () => 'merge' as const }

const identify = (dir: string): void => {
  run(dir, 'config', 'user.email', 'dev@example.test')
  run(dir, 'config', 'user.name', 'Dev')
}

const commitFile = (dir: string, name: string): void => {
  writeFileSync(path.join(dir, `${name}.txt`), `${name}\n`)
  run(dir, 'add', '-A')
  run(dir, 'commit', '-q', '-m', name)
}

type Sandbox = { repo: string; other: string; root: string }

/**
 * A repository whose main tracks origin/main, and a second clone ("other") that can publish commits
 * to origin the way a teammate would.
 */
const withRemote = async (body: (s: Sandbox) => Promise<void>): Promise<void> => {
  const root = mkdtempSync(path.join(tmpdir(), 'trace-sync-'))
  const origin = path.join(root, 'origin.git')
  const repo = path.join(root, 'repo')
  const other = path.join(root, 'other')
  try {
    run(root, 'init', '-q', '--bare', '-b', 'main', origin)
    run(root, 'init', '-q', '-b', 'main', repo)
    identify(repo)
    commitFile(repo, 'base')
    run(repo, 'remote', 'add', 'origin', origin)
    run(repo, 'push', '-q', '-u', 'origin', 'main')
    run(root, 'clone', '-q', origin, other)
    identify(other)
    await body({ repo, other, root })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const pull = (repo: string, fields: Omit<Extract<BranchAction, { op: 'pull' }>, 'op'>) =>
  branchActions.pull(repo, { op: 'pull', ...fields }, ctx)

const push = (repo: string, fields: Omit<Extract<BranchAction, { op: 'push' }>, 'op'>) =>
  branchActions.push(repo, { op: 'push', ...fields }, ctx)

const subjects = (repo: string): string[] => run(repo, 'log', '--format=%s').trim().split('\n')
const upstreamOf = (repo: string, branch: string): string =>
  run(repo, 'rev-parse', '--abbrev-ref', `${branch}@{u}`).trim()

test('pulling a branch of a remote brings its commits in and leaves the upstream alone', async () => {
  await withRemote(async ({ repo, other }) => {
    run(other, 'checkout', '-q', '-b', 'feat')
    commitFile(other, 'feature')
    run(other, 'push', '-q', 'origin', 'feat')

    await pull(repo, { remote: 'origin', branch: 'feat' })

    assert.ok(subjects(repo).includes('feature'))
    assert.equal(upstreamOf(repo, 'main'), 'origin/main')
  })
})

test('pulling a branch gets the branch even when the remote has a tag of the same name', async () => {
  await withRemote(async ({ repo, other }) => {
    run(other, 'tag', 'dup')
    run(other, 'checkout', '-q', '-b', 'dup')
    commitFile(other, 'on the dup branch')
    run(other, 'push', '-q', 'origin', 'refs/heads/dup', 'refs/tags/dup')

    await pull(repo, { remote: 'origin', branch: 'dup' })

    assert.equal(subjects(repo)[0], 'on the dup branch')
  })
})

test('a rebase pull replays local commits on the remote ones whatever pullMode says', async () => {
  await withRemote(async ({ repo, other }) => {
    commitFile(other, 'theirs')
    run(other, 'push', '-q', 'origin', 'main')
    commitFile(repo, 'mine')

    await pull(repo, { rebase: true })

    assert.equal(run(repo, 'log', '--merges', '--format=%h').trim(), '')
    assert.deepEqual(subjects(repo).slice(0, 2), ['mine', 'theirs'])
  })
})

test('pull refuses an unknown remote, an option-like branch and a branch without its remote', async () => {
  await withRemote(async ({ repo }) => {
    await assert.rejects(pull(repo, { remote: 'nope', branch: 'main' }), /Unknown remote/)
    await assert.rejects(
      pull(repo, { remote: '--upload-pack=x', branch: 'main' }),
      /Unknown remote/,
    )
    await assert.rejects(pull(repo, { remote: 'origin', branch: '--upload-pack=x' }), /Invalid/)
    await assert.rejects(pull(repo, { remote: 'origin' }), /Missing branch/)
    await assert.rejects(pull(repo, { branch: 'main' }), /needs its remote/)
  })
})

test('pushing to a second remote sets the upstream only for a branch that has none', async () => {
  await withRemote(async ({ repo, root }) => {
    const fork = path.join(root, 'fork.git')
    run(root, 'init', '-q', '--bare', '-b', 'main', fork)
    run(repo, 'remote', 'add', 'fork', fork)

    await push(repo, { remote: 'fork' })
    assert.match(run(repo, 'ls-remote', 'fork'), /refs\/heads\/main/)
    assert.equal(upstreamOf(repo, 'main'), 'origin/main')

    run(repo, 'checkout', '-q', '-b', 'topic')
    commitFile(repo, 'topic')
    await push(repo, { remote: 'fork' })
    assert.match(run(repo, 'ls-remote', 'fork'), /refs\/heads\/topic/)
    assert.equal(upstreamOf(repo, 'topic'), 'fork/topic')

    await assert.rejects(push(repo, { remote: 'nope' }), /Unknown remote/)
  })
})
