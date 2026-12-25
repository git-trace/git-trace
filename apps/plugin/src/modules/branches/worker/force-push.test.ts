// Force push: rewriting your own commits goes through, but a commit a teammate pushed is never lost,
// even when the background fetch has already moved origin/<branch> to it.
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { BranchAction } from '#src/modules/branches/branches.types.ts'
import { branchActions } from './branches.actions.ts'
import {
  type Sandbox,
  commitFile,
  ctx,
  remoteSubjects,
  run,
  withRemote,
} from './remote-sandbox.testkit.ts'

const forcePush = (repo: string, fields: Omit<Extract<BranchAction, { op: 'push' }>, 'op'> = {}) =>
  branchActions.push(repo, { op: 'push', force: true, ...fields }, ctx)

const amend = (repo: string, message: string): string =>
  run(repo, 'commit', '-q', '--amend', '-m', message)

/** Branch `local` with one published commit; the teammate's clone has the remote branch checked out. */
const publish = ({ repo, other }: Sandbox, local: string, remote = local): void => {
  run(repo, 'checkout', '-q', '-b', local)
  commitFile(repo, 'mine')
  run(repo, 'push', '-q', '-u', 'origin', `${local}:refs/heads/${remote}`)
  run(other, 'fetch', '-q')
  run(other, 'checkout', '-q', '-b', remote, '--track', `origin/${remote}`)
}

const teammatePushes = ({ other }: Sandbox): void => {
  commitFile(other, 'theirs')
  run(other, 'push', '-q')
}

test('an amended branch is force pushed, checked out or not', async () => {
  await withRemote(async (box) => {
    publish(box, 'foo')
    amend(box.repo, 'mine, amended')
    await forcePush(box.repo)
    assert.deepEqual(remoteSubjects(box.root, 'foo'), ['mine, amended', 'base'])

    amend(box.repo, 'mine, again')
    run(box.repo, 'checkout', '-q', 'main')
    await forcePush(box.repo, { branch: 'foo' })
    assert.deepEqual(remoteSubjects(box.root, 'foo'), ['mine, again', 'base'])
  })
})

test('a teammate commit that a background fetch brought in is not overwritten', async () => {
  await withRemote(async (box) => {
    publish(box, 'foo')
    teammatePushes(box)
    run(box.repo, 'fetch', '-q', '--all', '--prune')
    amend(box.repo, 'mine, amended')

    await assert.rejects(forcePush(box.repo), /remote ref updated since checkout/)
    run(box.repo, 'checkout', '-q', 'main')
    await assert.rejects(forcePush(box.repo, { branch: 'foo' }), /updated since checkout/)
    assert.deepEqual(remoteSubjects(box.root, 'foo'), ['theirs', 'mine', 'base'])
  })
})

test('after pulling the teammate commit, dropping it is a decision and goes through', async () => {
  await withRemote(async (box) => {
    publish(box, 'foo')
    teammatePushes(box)
    run(box.repo, 'pull', '-q', '--ff-only')
    run(box.repo, 'reset', '-q', '--hard', 'HEAD~1')
    await forcePush(box.repo)
    assert.deepEqual(remoteSubjects(box.root, 'foo'), ['mine', 'base'])
  })
})

test('an upstream of another name has the same protection', async () => {
  await withRemote(async (box) => {
    publish(box, 'fix', 'team/fix')
    amend(box.repo, 'mine, amended')
    await forcePush(box.repo, { branch: 'fix', to: 'upstream' })
    assert.deepEqual(remoteSubjects(box.root, 'team/fix'), ['mine, amended', 'base'])

    run(box.other, 'fetch', '-q')
    run(box.other, 'reset', '-q', '--hard', '@{upstream}')
    teammatePushes(box)
    amend(box.repo, 'mine, once more')
    // Not fetched yet: the remote is not where this repository last saw it.
    await assert.rejects(forcePush(box.repo, { to: 'upstream' }), /stale info/)
    run(box.repo, 'fetch', '-q')
    await assert.rejects(forcePush(box.repo, { to: 'upstream' }), /origin\/team\/fix has commits/)
    assert.deepEqual(remoteSubjects(box.root, 'team/fix'), ['theirs', 'mine, amended', 'base'])
  })
})

test('a Git without the check refuses to force push and says which version it needs', async () => {
  await withRemote(async (box) => {
    publish(box, 'foo')
    amend(box.repo, 'mine, amended')
    // Stands in for Git 2.29 and older, which stop at the unknown option before they push anything.
    const bin = path.join(box.root, 'bin')
    const real = run(box.root, '--exec-path').trim()
    mkdirSync(bin)
    writeFileSync(
      path.join(bin, 'git'),
      `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = --force-if-includes ]; then
    echo "error: unknown option \\\`force-if-includes'" >&2
    echo "usage: git push [<options>] [<repository> [<refspec>...]]" >&2
    exit 129
  fi
done
exec "${real}/git" "$@"
`,
    )
    chmodSync(path.join(bin, 'git'), 0o755)
    const { PATH } = process.env
    process.env.PATH = `${bin}:${PATH}`
    try {
      await assert.rejects(forcePush(box.repo), /needs Git 2\.30 or newer.*Nothing was pushed/s)
      assert.deepEqual(remoteSubjects(box.root, 'foo'), ['mine', 'base'])
      // An ordinary push does not need the check.
      run(box.repo, 'reset', '-q', '--hard', 'origin/foo')
      commitFile(box.repo, 'next')
      await branchActions.push(box.repo, { op: 'push' }, ctx)
      assert.deepEqual(remoteSubjects(box.root, 'foo'), ['next', 'mine', 'base'])
    } finally {
      process.env.PATH = PATH
    }
  })
})
