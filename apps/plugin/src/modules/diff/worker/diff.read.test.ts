// Diff queries against a real repository: working tree, staged, untracked, commit, and binary sizes.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { diff } from './diff.read.ts'

const run = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

test('reads each kind of diff and the sizes of a changed binary', async () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-diff-'))
  const put = (name: string, data: string | Buffer): void =>
    writeFileSync(path.join(repo, name), data)
  try {
    run(repo, 'init', '-q', '-b', 'main')
    run(repo, 'config', 'user.email', 'dev@example.test')
    run(repo, 'config', 'user.name', 'Dev')
    put('note.txt', 'alpha\n')
    put('blob.bin', Buffer.from([0, 1, 2, 3]))
    run(repo, 'add', '-A')
    run(repo, 'commit', '-q', '-m', 'base')
    const base = run(repo, 'rev-parse', 'HEAD').trim()

    put('note.txt', 'beta\n')
    const worktree = await diff(repo, { path: 'note.txt' })
    assert.ok(worktree.diff.includes('+beta'))
    assert.equal(worktree.truncated, false)
    assert.equal(worktree.binary, null)
    assert.equal((await diff(repo, { path: 'note.txt', staged: true })).diff, '')

    run(repo, 'add', 'note.txt')
    assert.ok((await diff(repo, { path: 'note.txt', staged: true })).diff.includes('-alpha'))

    put('extra.txt', 'brand new\n')
    assert.ok(
      (await diff(repo, { path: 'extra.txt', untracked: true })).diff.includes('+brand new'),
    )

    put('blob.bin', Buffer.from([0, 1, 2, 3, 4, 5]))
    run(repo, 'add', '-A')
    run(repo, 'commit', '-q', '-m', 'second')
    const tip = run(repo, 'rev-parse', 'HEAD').trim()
    const binary = await diff(repo, { path: 'blob.bin', hash: tip, parent: base })
    assert.deepEqual(binary.binary, { oldSize: 4, newSize: 6 })
    assert.ok((await diff(repo, { path: 'note.txt', hash: tip })).diff.includes('+beta'))

    // Two revisions without a path: every file that differs, as a compare shows it.
    run(repo, 'tag', 'start', base)
    const range = (await diff(repo, { hash: 'main', parent: 'refs/tags/start' })).diff
    assert.ok(range.includes('note.txt') && range.includes('blob.bin'))
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('rejects a query with neither a file nor a commit, an option-like revision and a bad stash', async () => {
  await assert.rejects(diff('.', {}))
  await assert.rejects(diff('.', { path: 'a.txt', hash: '--output=x' }))
  await assert.rejects(diff('.', { stash: 'main' }))
})
