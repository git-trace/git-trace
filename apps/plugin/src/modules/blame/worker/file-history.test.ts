// Blame and file history over a real repository in a temp folder, and the blame parser.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { parseBlame, readBlame, readFileHistory } from './file-history.ts'

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

test('blame porcelain: details once per commit, previous commit and uncommitted lines', () => {
  const a = 'a'.repeat(40)
  const z = '0'.repeat(40)
  const out = [
    `${a} 1 1 2`,
    'author Ann',
    'author-mail <ann@x.io>',
    'author-time 1700000000',
    'summary first words',
    `previous ${'b'.repeat(40)} old.txt`,
    'filename new.txt',
    '\tline one',
    `${a} 2 2`,
    '\t\tindented',
    `${z} 3 3 1`,
    'author Not Committed Yet',
    'filename new.txt',
    '\tdraft',
    '',
  ].join('\n')
  const { commits, lines } = parseBlame(out)
  assert.equal(commits.length, 2)
  assert.deepEqual(commits[0], {
    hash: a,
    author: 'Ann',
    email: 'ann@x.io',
    time: 1700000000000,
    summary: 'first words',
    path: 'new.txt',
    previous: { hash: 'b'.repeat(40), path: 'old.txt' },
  })
  assert.deepEqual(lines, [
    { c: 0, line: 1, text: 'line one' },
    { c: 0, line: 2, text: '\tindented' },
    { c: 1, line: 3, text: 'draft' },
  ])
})

test('blame and history follow a renamed file back to its first commit', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'git-trace-blame-'))
  try {
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.email', 't@example.com')
    git(dir, 'config', 'user.name', 'Tester')
    writeFileSync(path.join(dir, 'old.txt'), 'one\ntwo\nthree\nfour\nfive\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'add file')
    git(dir, 'mv', 'old.txt', 'new.txt')
    git(dir, 'commit', '-q', '-m', 'rename')
    writeFileSync(path.join(dir, 'new.txt'), 'one\nTWO\nthree\nfour\nfive\n')
    git(dir, 'commit', '-q', '-am', 'edit two')
    writeFileSync(path.join(dir, 'new.txt'), 'one\nTWO\nthree\nfour\nfive\nsix\n')

    const b = await readBlame(dir, 'new.txt', null)
    assert.equal(b.lines.length, 6)
    const by = (i: number) => b.commits[b.lines[i].c]
    assert.equal(by(0).summary, 'add file')
    assert.equal(by(0).path, 'old.txt')
    assert.equal(by(1).summary, 'edit two')
    assert.match(by(5).hash, /^0+$/)

    const atHead = await readBlame(dir, 'new.txt', 'HEAD')
    assert.equal(atHead.lines.length, 5)

    const h = await readFileHistory(dir, 'new.txt', null)
    assert.deepEqual(
      h.commits.map((c) => [c.subject, c.status, c.path, c.oldPath ?? null]),
      [
        ['edit two', 'M', 'new.txt', null],
        ['rename', 'R', 'new.txt', 'old.txt'],
        ['add file', 'A', 'old.txt', null],
      ],
    )
    assert.equal(h.hasMore, false)
    const page = await readFileHistory(dir, 'new.txt', null, 1, 1)
    assert.deepEqual([page.commits.map((c) => c.subject), page.hasMore], [['rename'], true])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
