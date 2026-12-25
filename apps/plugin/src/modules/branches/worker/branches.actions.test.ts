// Pull and push against real remotes: pulling another branch, a one-off rebase, pushing to a second
// remote, and the remote and branch names the worker refuses.
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { BranchAction } from '#src/modules/branches/branches.types.ts'
import { branchActions } from './branches.actions.ts'
import { commitFile, ctx, run, upstreamOf, withRemote } from './remote-sandbox.testkit.ts'

const pull = (repo: string, fields: Omit<Extract<BranchAction, { op: 'pull' }>, 'op'>) =>
  branchActions.pull(repo, { op: 'pull', ...fields }, ctx)

const push = (repo: string, fields: Omit<Extract<BranchAction, { op: 'push' }>, 'op'>) =>
  branchActions.push(repo, { op: 'push', ...fields }, ctx)

const subjects = (repo: string): string[] => run(repo, 'log', '--format=%s').trim().split('\n')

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
