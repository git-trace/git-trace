// Blame and file history against a real repository in a temp folder.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { readBlame, readFileHistory } from './file-history.ts'

const runGitIn = (dir: string, args: string[]): void => {
  execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'ignore', 'ignore'] })
}

const buildRepo = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'git-trace-history-'))
  const write = (name: string, body: string): void => writeFileSync(path.join(dir, name), body)
  runGitIn(dir, ['init', '-q', '-b', 'main'])
  runGitIn(dir, ['config', 'user.email', 'dev@example.org'])
  runGitIn(dir, ['config', 'user.name', 'Dev'])
  write('draft.md', 'alpha\nbeta\ngamma\ndelta\nepsilon\n')
  runGitIn(dir, ['add', '.'])
  runGitIn(dir, ['commit', '-q', '-m', 'create draft'])
  runGitIn(dir, ['mv', 'draft.md', 'final.md'])
  runGitIn(dir, ['commit', '-q', '-m', 'promote draft'])
  write('final.md', 'alpha\nBETA\ngamma\ndelta\nepsilon\n')
  runGitIn(dir, ['commit', '-q', '-a', '-m', 'shout beta'])
  write('final.md', 'alpha\nBETA\ngamma\ndelta\nepsilon\nzeta\n')
  return dir
}

test('blame traces lines through the rename and marks uncommitted lines', async () => {
  const dir = buildRepo()
  try {
    const live = await readBlame(dir, 'final.md', null)
    assert.equal(live.lines.length, 6)
    const commitOf = (i: number) => live.commits[live.lines[i].c]
    assert.equal(commitOf(0).summary, 'create draft')
    assert.equal(commitOf(0).path, 'draft.md')
    assert.equal(commitOf(1).summary, 'shout beta')
    assert.match(commitOf(5).hash, /^0+$/)

    const committed = await readBlame(dir, 'final.md', 'HEAD')
    assert.equal(committed.lines.length, 5)
    assert.equal(committed.rev, 'HEAD')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('blame reads unsaved text in place of the file on disk', async () => {
  const dir = buildRepo()
  try {
    const edited = await readBlame(dir, 'final.md', null, 'new top\nalpha\nBETA\n')
    const commitOf = (i: number) => edited.commits[edited.lines[i].c]
    assert.equal(edited.lines.length, 3)
    assert.match(commitOf(0).hash, /^0+$/)
    assert.equal(commitOf(1).summary, 'create draft')
    assert.equal(commitOf(2).summary, 'shout beta')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('history follows the rename and pages with a has-more flag', async () => {
  const dir = buildRepo()
  try {
    const all = await readFileHistory(dir, 'final.md', null)
    assert.deepEqual(
      all.commits.map((c) => [c.subject, c.status, c.path, c.oldPath ?? null]),
      [
        ['shout beta', 'M', 'final.md', null],
        ['promote draft', 'R', 'final.md', 'draft.md'],
        ['create draft', 'A', 'draft.md', null],
      ],
    )
    assert.equal(all.hasMore, false)

    const second = await readFileHistory(dir, 'final.md', null, 1, 1)
    assert.deepEqual(
      second.commits.map((c) => c.subject),
      ['promote draft'],
    )
    assert.equal(second.hasMore, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
