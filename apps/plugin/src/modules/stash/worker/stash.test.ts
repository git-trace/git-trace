// Stash list parsing, and saving, listing, reading and dropping stashes against a real repository.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { diff } from '../../diff/worker/diff.read.ts'
import { stashActions } from './stash.actions.ts'
import { parseStashes } from './stash.parse.ts'
import { stashes } from './stash.read.ts'

const ctx = { pullMode: async () => 'merge' as const }

const run = (cwd: string, ...args: string[]): void => {
  execFileSync('git', args, { cwd, stdio: ['ignore', 'ignore', 'ignore'] })
}

test('parses records separated by the record separator, tolerating the newline git adds', () => {
  const out = 'stash@{0}\x1fh1\x1f1700\x1fOn main: one\x1e\nstash@{1}\x1fh2\x1f\x1fWIP\x1e\n'
  assert.deepEqual(parseStashes(out), [
    { ref: 'stash@{0}', sha: 'h1', date: 1700, message: 'On main: one' },
    { ref: 'stash@{1}', sha: 'h2', date: 0, message: 'WIP' },
  ])
  assert.deepEqual(parseStashes(''), [])
})

test('stash keeps untracked files, shows them in its diff, and drop removes the entry', async () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-stash-'))
  try {
    run(repo, 'init', '-q', '-b', 'main')
    run(repo, 'config', 'user.email', 'dev@example.test')
    run(repo, 'config', 'user.name', 'Dev')
    writeFileSync(path.join(repo, 'a.txt'), 'one\n')
    run(repo, 'add', '-A')
    run(repo, 'commit', '-q', '-m', 'base')
    assert.deepEqual(await stashes(repo), [])

    writeFileSync(path.join(repo, 'a.txt'), 'two\n')
    writeFileSync(path.join(repo, 'fresh.txt'), 'new file\n')
    await stashActions.stash(repo, { op: 'stash', message: 'parked work' }, ctx)

    const list = await stashes(repo)
    assert.equal(list.length, 1)
    assert.ok(list[0].message.includes('parked work'))
    const shown = await diff(repo, { stash: list[0].ref })
    assert.ok(shown.diff.includes('fresh.txt'))
    assert.ok(shown.diff.includes('+two'))

    await stashActions.stashDrop(repo, { op: 'stashDrop', ref: list[0].ref }, ctx)
    assert.deepEqual(await stashes(repo), [])
    await assert.rejects(async () =>
      stashActions.stashApply(repo, { op: 'stashApply', ref: '--all' }, ctx),
    )
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})
