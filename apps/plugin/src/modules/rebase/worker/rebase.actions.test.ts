// Interactive rebases on a real repository: reorder, squash, reword, drop, a stop to edit, the root
// commit, and the ranges that are refused.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import type { RebaseStep } from '#src/modules/rebase/rebase.types.ts'
import { rebaseActions } from './rebase.actions.ts'
import { replayRange } from './rebase.read.ts'

const run = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

const ctx = { pullMode: async () => 'merge' as const }

/** A repository with commits one to four, each adding its own file. */
const withRepo = async (body: (repo: string) => Promise<void>): Promise<void> => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-rebase-'))
  try {
    run(repo, 'init', '-q', '-b', 'main')
    run(repo, 'config', 'user.email', 'dev@example.test')
    run(repo, 'config', 'user.name', 'Dev')
    for (const name of ['one', 'two', 'three', 'four']) {
      writeFileSync(path.join(repo, `${name}.txt`), `${name}\n`)
      run(repo, 'add', '-A')
      run(repo, 'commit', '-q', '-m', name)
    }
    await body(repo)
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
}

const subjects = (repo: string): string[] => run(repo, 'log', '--format=%s').trim().split('\n')
const hashOf = (repo: string, rev: string): string => run(repo, 'rev-parse', rev).trim()

/** Rebases from `from` with one action per replayed commit, by subject. */
const rebase = async (
  repo: string,
  from: string,
  plan: [string, RebaseStep['action'], string?][],
) => {
  const { commits } = await replayRange(repo, from)
  const bySubject = new Map(commits.map((c) => [c.subject, c.hash]))
  const steps = plan.map(([subject, action, message]) => ({
    hash: bySubject.get(subject) as string,
    action,
    ...(message === undefined ? {} : { message }),
  }))
  return rebaseActions.rebaseSteps(repo, { op: 'rebaseSteps', from, steps }, ctx)
}

test('the plan lists the chosen commit and every later one, oldest first', async () => {
  await withRepo(async (repo) => {
    const plan = await replayRange(repo, hashOf(repo, 'HEAD~2'))
    assert.deepEqual(
      plan.commits.map((c) => c.subject),
      ['two', 'three', 'four'],
    )
    assert.equal(plan.base, hashOf(repo, 'HEAD~3'))
    assert.equal((await replayRange(repo, hashOf(repo, 'HEAD~3'))).base, null)
  })
})

test('reorders, squashes, rewords with any characters and drops', async () => {
  await withRepo(async (repo) => {
    const message = "Two's new subject\n\nbody with `ticks` and $HOME"
    await rebase(repo, hashOf(repo, 'HEAD~2'), [
      ['four', 'pick'],
      ['two', 'reword', message],
      ['three', 'fixup'],
    ])
    assert.deepEqual(subjects(repo), ["Two's new subject", 'four', 'one'])
    assert.equal(run(repo, 'log', '-1', '--format=%B').trim(), message)
    assert.deepEqual(run(repo, 'ls-files').trim().split('\n').sort(), [
      'four.txt',
      'one.txt',
      'three.txt',
      'two.txt',
    ])

    await rebase(repo, hashOf(repo, 'HEAD~1'), [
      ['four', 'drop'],
      ["Two's new subject", 'pick'],
    ])
    assert.deepEqual(subjects(repo), ["Two's new subject", 'one'])
  })
})

test('an edit step stops the rebase there, and the root commit can be rewritten', async () => {
  await withRepo(async (repo) => {
    await rebase(repo, hashOf(repo, 'HEAD~3'), [
      ['one', 'reword', 'first'],
      ['two', 'squash'],
      ['three', 'edit'],
      ['four', 'pick'],
    ])
    assert.ok(run(repo, 'status').includes('interactive rebase in progress'))
    run(repo, 'rebase', '--continue')
    assert.deepEqual(subjects(repo), ['four', 'three', 'first'])
  })
})

test('refuses a commit off the branch, a merge in the range and a stale plan', async () => {
  await withRepo(async (repo) => {
    run(repo, 'checkout', '-q', '-b', 'side', 'HEAD~1')
    writeFileSync(path.join(repo, 'side.txt'), 'side\n')
    run(repo, 'add', '-A')
    run(repo, 'commit', '-q', '-m', 'side')
    const side = hashOf(repo, 'HEAD')
    run(repo, 'checkout', '-q', 'main')
    await assert.rejects(replayRange(repo, side))

    run(repo, 'merge', '-q', '--no-ff', '--no-edit', 'side')
    await assert.rejects(replayRange(repo, hashOf(repo, 'HEAD~2')))

    const steps = [{ hash: hashOf(repo, 'HEAD'), action: 'pick' as const }]
    await assert.rejects(
      rebaseActions.rebaseSteps(
        repo,
        { op: 'rebaseSteps', from: hashOf(repo, 'HEAD'), steps },
        ctx,
      ),
    )
  })
})
