// A push of one branch moves that branch and no other, whatever the git config would add to a bare
// `git push`: every case here is a config under which git itself pushes other branches, or elsewhere.
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { BranchAction } from '#src/modules/branches/branches.types.ts'
import { branchActions } from './branches.actions.ts'
import { pushPlan } from './branches.push.ts'
import { commitFile, ctx, run, upstreamOf, withRemote } from './remote-sandbox.testkit.ts'

const push = (repo: string, fields: Omit<Extract<BranchAction, { op: 'push' }>, 'op'> = {}) =>
  branchActions.push(repo, { op: 'push', ...fields }, ctx)

/** Subject of the newest commit of every ref of a bare repository, by the ref's name. */
const tips = (root: string, bare = 'origin.git'): Record<string, string> =>
  Object.fromEntries(
    run(path.join(root, bare), 'for-each-ref', '--format=%(refname) %(subject)')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const cut = line.indexOf(' ')
        return [line.slice(0, cut).replace('refs/heads/', ''), line.slice(cut + 1)]
      }),
  )

/** main and foo are both on the remote, and both have a commit that is not; foo is checked out. */
const twoAhead = (repo: string): void => {
  run(repo, 'branch', 'foo')
  run(repo, 'push', '-q', '-u', 'origin', 'foo')
  commitFile(repo, 'unfinished main')
  run(repo, 'checkout', '-q', 'foo')
  commitFile(repo, 'work on foo')
}

for (const [what, config] of Object.entries({
  'push.default=matching': ['push.default', 'matching'],
  'a push refspec for every branch': ['remote.origin.push', 'refs/heads/*'],
  'a push refspec that maps every branch': ['remote.origin.push', 'refs/heads/*:refs/heads/*'],
  'a push refspec for another branch': ['remote.origin.push', 'refs/heads/main'],
  'push.default=nothing': ['push.default', 'nothing'],
}))
  test(`${what}: only the branch that was asked for is pushed`, async () => {
    await withRemote(async ({ repo, root }) => {
      twoAhead(repo)
      run(repo, 'config', ...config)
      await push(repo)
      assert.deepEqual(tips(root), { main: 'base', foo: 'work on foo' })
      // The same from another branch, as in the branch menu.
      commitFile(repo, 'more on foo')
      run(repo, 'checkout', '-q', 'main')
      await push(repo, { branch: 'foo' })
      assert.deepEqual(tips(root), { main: 'base', foo: 'more on foo' })
    })
  })

test('a refspec for HEAD (Gerrit) sends the checked-out branch to review, and only that one', async () => {
  await withRemote(async ({ repo, root }) => {
    twoAhead(repo)
    run(repo, 'config', 'remote.origin.push', 'HEAD:refs/for/main')
    await push(repo)
    assert.deepEqual(tips(root), { main: 'base', foo: 'base', 'refs/for/main': 'work on foo' })
    await push(repo, { branch: 'main' })
    assert.deepEqual(tips(root), {
      main: 'unfinished main',
      foo: 'base',
      'refs/for/main': 'work on foo',
    })
  })
})

test('a new branch sent to review does not track the review ref', async () => {
  await withRemote(async ({ repo, root }) => {
    run(repo, 'config', 'remote.origin.push', 'HEAD:refs/for/main')
    run(repo, 'checkout', '-q', '-b', 'topic')
    commitFile(repo, 'topic work')
    await push(repo)
    assert.deepEqual(tips(root), { main: 'base', 'refs/for/main': 'topic work' })
    assert.equal(upstreamOf(repo, 'topic'), '')
  })
})

test('a refspec that renames branches is followed for the branch that is pushed', async () => {
  await withRemote(async ({ repo, root }) => {
    twoAhead(repo)
    run(repo, 'config', '--add', 'remote.origin.push', 'refs/heads/main')
    run(repo, 'config', '--add', 'remote.origin.push', 'refs/heads/*:refs/heads/dev/*')
    await push(repo)
    assert.deepEqual(tips(root), { main: 'base', foo: 'base', 'dev/foo': 'work on foo' })
  })
})

test('remote.pushDefault and pushRemote decide the remote of every kind of branch', async () => {
  await withRemote(async ({ repo, root }) => {
    for (const name of ['fork', 'mine']) {
      run(root, 'init', '-q', '--bare', '-b', 'main', `${root}/${name}.git`)
      run(repo, 'remote', 'add', name, `${root}/${name}.git`)
    }
    twoAhead(repo)
    run(repo, 'config', 'remote.pushDefault', 'fork')
    run(repo, 'config', 'branch.main.pushRemote', 'mine')

    await push(repo)
    await push(repo, { branch: 'main' })
    run(repo, 'checkout', '-q', '-b', 'topic')
    await push(repo)
    run(repo, 'branch', 'later')
    await push(repo, { branch: 'later' })

    assert.deepEqual(tips(root), { main: 'base', foo: 'base' })
    assert.deepEqual(tips(root, 'fork.git'), {
      foo: 'work on foo',
      later: 'work on foo',
      topic: 'work on foo',
    })
    assert.deepEqual(tips(root, 'mine.git'), { main: 'unfinished main' })
    // What they are compared with and pulled from stays; a branch without an upstream gets one.
    assert.deepEqual(
      ['main', 'foo', 'topic'].map((name) => upstreamOf(repo, name)),
      ['origin/main', 'origin/foo', 'fork/topic'],
    )
  })
})

test('a branch that tracks a local branch is pushed to the remote and goes on tracking it', async () => {
  await withRemote(async ({ repo, root }) => {
    run(repo, 'checkout', '-q', '-b', 'stacked', '--track', 'main')
    commitFile(repo, 'on top of main')
    await push(repo)
    assert.deepEqual(tips(root), { main: 'base', stacked: 'on top of main' })
    assert.equal(upstreamOf(repo, 'stacked'), 'main')
  })
})

test('a branch whose remote is a URL goes back there', async () => {
  await withRemote(async ({ repo, root }) => {
    // How `gh pr checkout` sets up the branch of a contributor's fork.
    run(root, 'init', '-q', '--bare', '-b', 'main', `${root}/contributor.git`)
    run(repo, 'checkout', '-q', '-b', 'patch')
    commitFile(repo, 'review fixes')
    run(repo, 'config', 'branch.patch.remote', `${root}/contributor.git`)
    run(repo, 'config', 'branch.patch.merge', 'refs/heads/patch')
    await push(repo)
    assert.deepEqual(tips(root), { main: 'base' })
    assert.deepEqual(tips(root, 'contributor.git'), { patch: 'review fixes' })
  })
})

test('a force push through a renaming refspec cannot lose a commit of a teammate', async () => {
  await withRemote(async ({ repo, other, root }) => {
    twoAhead(repo)
    run(repo, 'config', 'remote.origin.push', 'refs/heads/*:refs/heads/dev/*')
    await push(repo)
    run(repo, 'commit', '-q', '--amend', '-m', 'work on foo, amended')
    await push(repo, { force: true })
    assert.equal(tips(root)['dev/foo'], 'work on foo, amended')

    run(other, 'fetch', '-q')
    run(other, 'checkout', '-q', '-b', 'dev/foo', '--track', 'origin/dev/foo')
    commitFile(other, 'theirs')
    run(other, 'push', '-q')
    run(repo, 'fetch', '-q')
    run(repo, 'commit', '-q', '--amend', '-m', 'work on foo, again')
    await assert.rejects(push(repo, { force: true }), /origin\/dev\/foo has commits/)
    assert.equal(tips(root)['dev/foo'], 'theirs')
  })
})

/** What the dialog says about pushing `branch`, in one line. */
const announced = async (repo: string, branch: string, remote?: string): Promise<string> => {
  const plan = await pushPlan(repo, { branch, ...(remote ? { remote } : {}) })
  if (plan.question) return `ask: ${plan.question.own} or ${plan.question.upstream}`
  return [plan.target, plan.isNew && 'new', plan.setsUpstream && 'upstream']
    .filter(Boolean)
    .join(', ')
}

test('the dialog names the place the push goes to, whatever the config says', async () => {
  await withRemote(async ({ repo, root }) => {
    run(root, 'init', '-q', '--bare', '-b', 'main', `${root}/fork.git`)
    run(repo, 'remote', 'add', 'fork', `${root}/fork.git`)
    twoAhead(repo)
    run(repo, 'branch', 'topic')
    assert.equal(await announced(repo, 'foo'), 'origin/foo')
    assert.equal(await announced(repo, 'topic'), 'origin/topic, new, upstream')
    assert.equal(await announced(repo, 'foo', 'fork'), 'fork/foo, new')

    run(repo, 'config', 'remote.pushDefault', 'fork')
    assert.equal(await announced(repo, 'foo'), 'fork/foo, new')
    await push(repo)
    assert.equal(tips(root, 'fork.git').foo, 'work on foo')
    assert.equal(await announced(repo, 'foo'), 'fork/foo')
    assert.equal(await announced(repo, 'topic'), 'fork/topic, new, upstream')

    run(repo, 'config', 'branch.foo.pushRemote', 'origin')
    assert.equal(await announced(repo, 'foo'), 'origin/foo')
    run(repo, 'config', 'remote.origin.push', 'HEAD:refs/for/main')
    assert.equal(await announced(repo, 'foo'), 'refs/for/main on origin')
    run(repo, 'config', 'remote.origin.push', 'refs/heads/*:refs/heads/dev/*')
    assert.equal(await announced(repo, 'foo'), 'origin/dev/foo, new')
    assert.equal(await announced(repo, 'topic'), 'fork/topic, new, upstream')
  })
})

test('a remote given by its URL is shown without the password in it, and never called new', async () => {
  await withRemote(async ({ repo }) => {
    run(repo, 'branch', 'patch')
    run(repo, 'config', 'branch.patch.merge', 'refs/heads/patch')
    run(repo, 'config', 'branch.patch.remote', 'https://me:s3cret@example.test/app.git')
    assert.equal(await announced(repo, 'patch'), 'patch on https://example.test/app.git')
  })
})

test('a branch whose remote branch was deleted is announced as new again', async () => {
  await withRemote(async ({ repo }) => {
    twoAhead(repo)
    run(repo, 'push', '-q', 'origin', '--delete', 'foo')
    assert.equal(await announced(repo, 'foo'), 'origin/foo, new')
  })
})
