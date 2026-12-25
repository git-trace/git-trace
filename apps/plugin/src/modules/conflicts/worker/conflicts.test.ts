// Conflict reading and settling against a real repository stopped in a merge.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import {
  conflictInfo,
  operationInProgress,
  readConflict,
  resolveSide,
  writeResolved,
} from './conflicts.ts'

const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', args, { cwd, stdio: ['ignore', 'ignore', 'ignore'] })
}

const put = (repo: string, name: string, text: string): void =>
  writeFileSync(path.join(repo, name), text)

/** main and topic both change poem.txt, and topic deletes gone.txt while main edits it. */
const stoppedMerge = (): string => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-conflict-'))
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'dev@example.test')
  git(repo, 'config', 'user.name', 'Dev')
  put(repo, 'poem.txt', 'roses\nviolets\nsugar\n')
  put(repo, 'gone.txt', 'v1\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'base')
  git(repo, 'checkout', '-q', '-b', 'topic')
  put(repo, 'poem.txt', 'roses\nlilacs\nsugar\n')
  git(repo, 'rm', '-q', 'gone.txt')
  git(repo, 'commit', '-q', '-am', 'topic work')
  git(repo, 'checkout', '-q', 'main')
  put(repo, 'poem.txt', 'roses\nirises\nsugar\n')
  put(repo, 'gone.txt', 'v2\n')
  git(repo, 'commit', '-q', '-am', 'main work')
  try {
    git(repo, 'merge', 'topic')
  } catch {
    // the merge stops on purpose
  }
  return repo
}

test('a stopped merge is listed with its files, labels and kinds', async () => {
  const repo = stoppedMerge()
  try {
    assert.equal(await operationInProgress(repo), 'merge')
    const info = await conflictInfo(repo)
    assert.deepEqual([info.op, info.oursLabel, info.theirsLabel], ['merge', 'main', 'topic'])
    const kinds = Object.fromEntries(info.files.map((f) => [f.path, f.type]))
    assert.deepEqual(kinds, { 'gone.txt': 'deleted by them', 'poem.txt': 'both modified' })
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('the three versions of a file come back as text, a deletion as a structural case', async () => {
  const repo = stoppedMerge()
  try {
    const poem = await readConflict(repo, 'poem.txt')
    assert.equal(poem.whole, false)
    assert.equal(poem.base?.text, 'roses\nviolets\nsugar\n')
    assert.equal(poem.ours?.text, 'roses\nirises\nsugar\n')
    assert.equal(poem.theirs?.text, 'roses\nlilacs\nsugar\n')
    assert.equal(poem.deleted, null)
    assert.ok(poem.current?.text.includes('<<<<<<<'))
    const gone = await readConflict(repo, 'gone.txt')
    assert.equal(gone.whole, 'structural')
    assert.equal(gone.deleted, 'theirs')
    assert.equal(gone.ours, null)
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('a merged text is staged and written; a whole side settles the rest', async () => {
  const repo = stoppedMerge()
  try {
    await writeResolved(repo, 'poem.txt', 'roses\nirises and lilacs\nsugar\n')
    assert.equal(
      readFileSync(path.join(repo, 'poem.txt'), 'utf8'),
      'roses\nirises and lilacs\nsugar\n',
    )
    await assert.rejects(readConflict(repo, 'poem.txt'))
    await assert.rejects(writeResolved(repo, 'poem.txt', 'again\n'))

    await resolveSide(repo, ['gone.txt'], 'theirs')
    assert.equal(existsSync(path.join(repo, 'gone.txt')), false)
    assert.deepEqual((await conflictInfo(repo)).files, [])
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('bad input is refused before git runs', async () => {
  await assert.rejects(resolveSide('/nowhere', ['x'], 'both' as never))
  await assert.rejects(writeResolved('/nowhere', 'x', 42))
})
