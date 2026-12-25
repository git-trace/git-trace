// Where a push lands: a new branch never tracks the branch it started from, and a branch that tracks
// one of another name is pushed there only when the person, or their git config, says so.
import { chmodSync, existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { BranchAction } from '#src/modules/branches/branches.types.ts'
import { runAction } from '../../../core/worker/action-dispatch.ts'
import { branchActions } from './branches.actions.ts'
import { pushPlan } from './branches.push.ts'
import {
  commitFile,
  ctx,
  remoteSubjects,
  run,
  upstreamOf,
  withRemote,
} from './remote-sandbox.testkit.ts'

const push = (repo: string, fields: Omit<Extract<BranchAction, { op: 'push' }>, 'op'> = {}) =>
  branchActions.push(repo, { op: 'push', ...fields }, ctx)

const create = (repo: string, name: string, start: string, checkout = true) =>
  branchActions.createBranch(repo, { op: 'createBranch', name, start, checkout }, ctx)

/** The question the dialog asks before it pushes `branch`; null when there is only one place to go. */
const question = async (repo: string, branch: string) => (await pushPlan(repo, { branch })).question

/** Branch foo with one commit, tracking origin/main as older versions of the panel created it. */
const fooTracksMain = (repo: string): void => {
  run(repo, 'checkout', '-q', '-b', 'foo', '--track', 'origin/main')
  commitFile(repo, 'work on foo')
}

test('a branch created from origin/main tracks nothing, and its push creates its own branch', async () => {
  await withRemote(async ({ repo, root }) => {
    await create(repo, 'foo', 'origin/main')
    await create(repo, 'bar', 'refs/remotes/origin/main', false)
    assert.deepEqual([upstreamOf(repo, 'foo'), upstreamOf(repo, 'bar')], ['', ''])

    commitFile(repo, 'work on foo')
    run(repo, 'checkout', '-q', 'main')
    await push(repo, { branch: 'foo' })

    assert.deepEqual(remoteSubjects(root, 'main'), ['base'])
    assert.deepEqual(remoteSubjects(root, 'foo'), ['work on foo', 'base'])
    assert.equal(upstreamOf(repo, 'foo'), 'origin/foo')
  })
})

test('a branch created from the remote branch of its own name still tracks it', async () => {
  await withRemote(async ({ repo, other }) => {
    run(other, 'push', '-q', 'origin', 'main:refs/heads/feat', 'main:refs/heads/fix')
    run(repo, 'fetch', '-q')
    await create(repo, 'feat', 'origin/feat')
    await create(repo, 'fix', 'refs/remotes/origin/fix', false)
    assert.equal(upstreamOf(repo, 'feat'), 'origin/feat')
    assert.equal(upstreamOf(repo, 'fix'), 'origin/fix')
  })
})

test('an old branch that tracks origin/main is not pushed there without being asked', async () => {
  await withRemote(async ({ repo, root }) => {
    fooTracksMain(repo)
    // From another branch, as in the branch menu; then checked out, as in Commit and push.
    run(repo, 'checkout', '-q', 'main')
    await assert.rejects(push(repo, { branch: 'foo' }), /foo tracks origin\/main/)
    run(repo, 'checkout', '-q', 'foo')
    await assert.rejects(push(repo), /foo tracks origin\/main/)
    assert.deepEqual(remoteSubjects(root, 'main'), ['base'])

    assert.deepEqual(await question(repo, 'foo'), {
      upstream: 'origin/main',
      own: 'origin/foo',
      ownExists: false,
      preferred: 'own',
      retracks: true,
    })
    await push(repo, { branch: 'foo', to: 'own' })
    assert.deepEqual(remoteSubjects(root, 'main'), ['base'])
    assert.deepEqual(remoteSubjects(root, 'foo'), ['work on foo', 'base'])
    // From now on it is an ordinary branch: nothing is asked again.
    assert.equal(upstreamOf(repo, 'foo'), 'origin/foo')
    assert.equal(await question(repo, 'foo'), null)
  })
})

test('a branch that tracks another name on purpose can be pushed to its upstream', async () => {
  await withRemote(async ({ repo, other, root }) => {
    run(other, 'push', '-q', 'origin', 'main:refs/heads/team/fix')
    run(repo, 'fetch', '-q')
    run(repo, 'checkout', '-q', '-b', 'fix', '--track', 'origin/team/fix')
    commitFile(repo, 'the fix')

    await push(repo, { branch: 'fix', to: 'upstream' })
    assert.deepEqual(remoteSubjects(root, 'team/fix'), ['the fix', 'base'])
    assert.equal(upstreamOf(repo, 'fix'), 'origin/team/fix')

    commitFile(repo, 'more')
    run(repo, 'checkout', '-q', 'main')
    await push(repo, { branch: 'fix', to: 'upstream' })
    assert.deepEqual(remoteSubjects(root, 'team/fix'), ['more', 'the fix', 'base'])
    assert.deepEqual(remoteSubjects(root, 'fix'), [])
  })
})

test('push.default answers the question for people who set it', async () => {
  await withRemote(async ({ repo, root }) => {
    fooTracksMain(repo)
    run(repo, 'config', 'push.default', 'upstream')
    assert.equal((await question(repo, 'foo'))?.preferred, 'upstream')
    await push(repo)
    assert.deepEqual(remoteSubjects(root, 'main'), ['work on foo', 'base'])

    commitFile(repo, 'second')
    run(repo, 'config', 'push.default', 'current')
    assert.equal((await question(repo, 'foo'))?.retracks, false)
    await push(repo)
    assert.deepEqual(remoteSubjects(root, 'main'), ['work on foo', 'base'])
    assert.deepEqual(remoteSubjects(root, 'foo'), ['second', 'work on foo', 'base'])
    // They track origin/main on purpose, so the upstream stays.
    assert.equal(upstreamOf(repo, 'foo'), 'origin/main')
  })
})

test('a fork set up with remote.pushDefault gets the branch, and the upstream stays', async () => {
  await withRemote(async ({ repo, root }) => {
    run(root, 'init', '-q', '--bare', '-b', 'main', `${root}/fork.git`)
    run(repo, 'remote', 'add', 'fork', `${root}/fork.git`)
    run(repo, 'config', 'remote.pushDefault', 'fork')
    fooTracksMain(repo)

    assert.equal((await question(repo, 'foo'))?.own, 'fork/foo')
    await push(repo)
    assert.match(run(repo, 'ls-remote', 'fork'), /refs\/heads\/foo/)
    assert.deepEqual(remoteSubjects(root, 'main'), ['base'])
    assert.equal(upstreamOf(repo, 'foo'), 'origin/main')
  })
})

test('a push refspec in the config (Gerrit) keeps deciding for the checked-out branch', async () => {
  await withRemote(async ({ repo, root }) => {
    fooTracksMain(repo)
    run(repo, 'config', 'remote.origin.push', 'HEAD:refs/heads/review/main')
    assert.equal(await question(repo, 'foo'), null)
    await push(repo, { branch: 'foo' })
    assert.deepEqual(remoteSubjects(root, 'review/main'), ['work on foo', 'base'])
    assert.deepEqual(remoteSubjects(root, 'main'), ['base'])
  })
})

/** foo is checked out, and main has a commit of its own that nobody asked to push. */
const committedOnFoo = (repo: string): void => {
  commitFile(repo, 'unfinished main')
  run(repo, 'checkout', '-q', '-b', 'foo', 'origin/main', '--no-track')
  commitFile(repo, 'work on foo')
}

for (const [what, away] of Object.entries({
  'another branch is checked out': ['checkout', '-q', 'main'],
  'no branch is checked out': ['checkout', '-q', '--detach'],
}))
  test(`the push after a commit sends nothing when ${what} by then`, async () => {
    await withRemote(async ({ repo, root }) => {
      committedOnFoo(repo)
      run(repo, ...away)
      const late = push(repo, { committedOn: 'foo' })
      await assert.rejects(late, /nothing was pushed: .* checked out now, not foo/i)
      assert.deepEqual(remoteSubjects(root, 'main'), ['base'])
      assert.deepEqual(remoteSubjects(root, 'foo'), [])

      run(repo, 'checkout', '-q', 'foo')
      await push(repo, { committedOn: 'foo' })
      assert.deepEqual(remoteSubjects(root, 'foo'), ['work on foo', 'base'])
      assert.deepEqual(remoteSubjects(root, 'main'), ['base'])
    })
  })

test('a commit made without a branch is not followed by a push of the branch checked out later', async () => {
  await withRemote(async ({ repo, root }) => {
    committedOnFoo(repo)
    await assert.rejects(push(repo, { committedOn: '' }), /nothing was pushed: foo is checked out/i)
    run(repo, 'checkout', '-q', '--detach')
    await assert.rejects(push(repo, { committedOn: '' }), /HEAD is detached/)
    assert.deepEqual(remoteSubjects(root, 'foo'), [])
  })
})

test('a tag called like the branch does not stand in the way of the push after a commit', async () => {
  await withRemote(async ({ repo, root }) => {
    committedOnFoo(repo)
    run(repo, 'tag', 'foo', 'main')
    await push(repo, { committedOn: 'foo' })
    assert.deepEqual(remoteSubjects(root, 'foo'), ['work on foo', 'base'])
  })
})

test('a branch keeps its name while it is being pushed, so that its upstream finds it', async () => {
  if (process.platform === 'win32') return
  await withRemote(async ({ repo, root }) => {
    const [started, go] = ['started', 'go'].map((name) => path.join(root, name))
    const hook = path.join(root, 'origin.git', 'hooks', 'pre-receive')
    const waiting = `touch '${started}'; until [ -e '${go}' ]; do sleep 0.02; done`
    writeFileSync(hook, `#!/bin/sh\n${waiting}\n`)
    chmodSync(hook, 0o755)
    for (const name of ['foo', 'bar']) await create(repo, name, 'main', false)
    const act = (action: BranchAction) => runAction(repo, action, ctx)
    const isRefused = (err: unknown): boolean => {
      const { message, code } = err as Error & { code: string }
      assert.equal(message, 'foo is being pushed. Try again when the push has ended.')
      return code === 'conflict'
    }

    const pushed = push(repo, { branch: 'foo' })
    try {
      for (let turn = 0; turn < 250 && !existsSync(started); turn++)
        await new Promise((done) => setTimeout(done, 20))
      await assert.rejects(act({ op: 'renameBranch', from: 'foo', to: 'baz' }), isRefused)
      await assert.rejects(act({ op: 'deleteBranch', name: 'foo', force: true }), isRefused)
      await act({ op: 'renameBranch', from: 'bar', to: 'other' })
      await act({ op: 'deleteBranch', name: 'other', force: true })
    } finally {
      writeFileSync(go, '')
      await pushed
    }
    await act({ op: 'renameBranch', from: 'foo', to: 'baz' })
    assert.equal(upstreamOf(repo, 'baz'), 'origin/foo')
    await act({ op: 'deleteBranch', name: 'baz', force: true })
    const left = run(repo, 'config', '--list', '--local').match(/^branch\.(foo|baz)\..*/gm)
    assert.equal(left, null)
  })
})
