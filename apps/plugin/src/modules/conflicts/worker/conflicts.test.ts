// Conflict reading and settling against a real repository stopped in a merge.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import {
  conflictInfo,
  conflictStamp,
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
    const { stamp } = await readConflict(repo, 'poem.txt')
    await writeResolved(repo, 'poem.txt', 'roses\nirises and lilacs\nsugar\n', stamp)
    assert.equal(
      readFileSync(path.join(repo, 'poem.txt'), 'utf8'),
      'roses\nirises and lilacs\nsugar\n',
    )
    await assert.rejects(readConflict(repo, 'poem.txt'))
    await assert.rejects(writeResolved(repo, 'poem.txt', 'again\n', stamp), /no longer in conflict/)

    await resolveSide(repo, ['gone.txt'], 'theirs')
    assert.equal(existsSync(path.join(repo, 'gone.txt')), false)
    assert.deepEqual((await conflictInfo(repo)).files, [])
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('bad input is refused before git runs', async () => {
  await assert.rejects(resolveSide('/nowhere', ['x'], 'both' as never))
  await assert.rejects(writeResolved('/nowhere', 'x', 42, ''))
})

/** Everything a write could have touched: the file, its three stages, and what is staged. */
const traces = (repo: string): string[] => [
  readFileSync(path.join(repo, 'poem.txt'), 'utf8'),
  execFileSync('git', ['ls-files', '-s'], { cwd: repo, encoding: 'utf8' }),
]

/** A rebase of two commits that both conflict on poem.txt, stopped at the first one. */
const stoppedRebase = (): string => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-conflict-'))
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'dev@example.test')
  git(repo, 'config', 'user.name', 'Dev')
  const commit = (text: string): void => {
    put(repo, 'poem.txt', text)
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', 'poem')
  }
  commit('roses\nviolets\nsugar\n')
  git(repo, 'checkout', '-q', '-b', 'topic')
  commit('roses\nlilacs\nsugar\n')
  commit('roses\ntulips\nsugar\n')
  git(repo, 'checkout', '-q', 'main')
  commit('roses\nirises\nsugar\n')
  git(repo, 'checkout', '-q', 'topic')
  try {
    git(repo, 'rebase', 'main')
  } catch {
    // the rebase stops on purpose
  }
  return repo
}

test('a Result made for one step of a rebase is not written over the conflict of the next', async () => {
  const repo = stoppedRebase()
  try {
    const first = await readConflict(repo, 'poem.txt')
    // The rebase goes on in a terminal and stops again on the same file.
    put(repo, 'poem.txt', 'roses\nirises, lilacs\nsugar\n')
    git(repo, 'add', '-A')
    try {
      git(repo, '-c', 'core.editor=true', 'rebase', '--continue')
    } catch {
      // stopped at the second commit
    }
    const second = await readConflict(repo, 'poem.txt')
    assert.equal(second.theirs?.text, 'roses\ntulips\nsugar\n')
    const before = traces(repo)

    await assert.rejects(
      writeResolved(repo, 'poem.txt', 'old\n', first.stamp),
      /nothing was written/,
    )
    await assert.rejects(
      resolveSide(repo, ['poem.txt'], 'ours', first.stamp),
      /nothing was written/,
    )
    assert.deepEqual(traces(repo), before)

    await writeResolved(repo, 'poem.txt', 'new\n', second.stamp)
    assert.equal(traces(repo)[0], 'new\n')
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('a Result is not written over edits made to the file after the editor opened', async () => {
  const repo = stoppedMerge()
  try {
    const { stamp } = await readConflict(repo, 'poem.txt')
    assert.deepEqual(await conflictStamp(repo, 'poem.txt'), { stamp })
    put(repo, 'poem.txt', 'roses\nmerged by hand elsewhere\nsugar\n')
    const before = traces(repo)
    assert.notEqual((await conflictStamp(repo, 'poem.txt')).stamp, stamp)
    await assert.rejects(writeResolved(repo, 'poem.txt', 'mine\n', stamp), /nothing was written/)
    assert.deepEqual(traces(repo), before)

    // A side taken for the whole file throws those edits away just the same.
    await assert.rejects(resolveSide(repo, ['poem.txt'], 'theirs', stamp), /nothing was written/)
    assert.deepEqual(traces(repo), before)
    git(repo, 'add', '-A')
    assert.deepEqual(await conflictStamp(repo, 'poem.txt'), { stamp: null })
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

test('a conflict without a file on disk can still be settled', async () => {
  const repo = stoppedMerge()
  try {
    rmSync(path.join(repo, 'poem.txt'), { force: true })
    const { current, stamp } = await readConflict(repo, 'poem.txt')
    assert.equal(current, null)
    await writeResolved(repo, 'poem.txt', 'merged\n', stamp)
    assert.equal(traces(repo)[0], 'merged\n')
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})
