// The question before a commit, on real repositories: which unsaved files it is asked about, and what
// each answer puts in the commit.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import {
  BASE,
  COMMIT,
  SAVE,
  editor,
  git,
  startRepo,
  type,
  type Repo,
} from './unsaved-files.testkit.ts'

test('a file that is staged whole goes into the commit as it was saved', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  type(r.at('a.txt'), 'staged\ntyped\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('a.txt'), 'staged\ntyped\n')
  assert.deepEqual(editor.asked, ['a.txt\n\nWithout saving, the commit leaves these changes out.'])
  assert.equal(r.status(), '')
})

test('a file staged in part is saved, and only the part that was staged is committed', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'ONE\ntwo\nthree\n')
  git(r.repo, 'add', 'a.txt')
  await writeFile(r.at('a.txt'), 'ONE\ntwo\nTHREE\n')
  type(r.at('a.txt'), 'ONE\ntwo\nTHREE\ntyped\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('a.txt'), 'ONE\ntwo\nthree\n')
  assert.equal(await readFile(r.at('a.txt'), 'utf8'), 'ONE\ntwo\nTHREE\ntyped\n')
  assert.deepEqual(r.staged, [])
  assert.match(editor.asked[0], /^a\.txt \(staged in part, .*either way\)$/)
})

test('committing without saving takes what is on disk and leaves the editor alone', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  const doc = type(r.at('a.txt'), 'typed\n')
  editor.answer = COMMIT
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('a.txt'), 'staged\n')
  assert.equal(doc.isDirty, true)
})

test('cancelling changes nothing', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  const doc = type(r.at('a.txt'), 'typed\n')
  editor.answer = undefined
  assert.equal(await r.commit(), false)
  assert.deepEqual([r.count(), r.status(), doc.isDirty, r.staged], [1, 'M  a.txt', true, []])
})

test('files that are not in the commit are not asked about', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  // Changed but not staged, not changed on disk, new, staged as deleted, and a merge tab's stub.
  await writeFile(r.at('b.txt'), 'not staged\n')
  type(r.at('b.txt'), 'typed\n')
  type(r.at('dir/new.txt'), 'typed\n')
  git(r.repo, 'rm', '-q', '--cached', 'dir/c.txt')
  type(r.at('dir/c.txt'), 'typed\n')
  type(r.at('a.txt'), 'draft\n').uri.scheme = 'git-trace'
  assert.equal(await r.ask(), true)
  assert.deepEqual(editor.asked, [])
})

test('committing every tracked change takes tracked files only', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'changed\n')
  await writeFile(r.at('.gitignore'), '*.log\n')
  type(r.at('a.txt'), 'changed\ntyped\n')
  // Without a change on disk: saved, it is one more tracked change.
  type(r.at('dir/c.txt'), 'typed\n')
  type(r.at('new.txt'), 'typed\n')
  type(r.at('debug.log'), 'typed\n')
  editor.answer = SAVE
  assert.equal(await r.commit('--all'), true)
  assert.match(editor.asked[0], /^a\.txt\ndir\/c\.txt\n\n/)
  assert.equal(r.committed('a.txt'), 'changed\ntyped\n')
  assert.equal(r.committed('dir/c.txt'), 'typed\n')
  assert.equal(r.status(), '?? .gitignore')
  assert.deepEqual(r.staged, [])
})

test('an amend asks about what is staged, and not at all when it only changes the message', async (t) => {
  const r = await startRepo(t)
  const doc = type(r.at('a.txt'), 'typed\n')
  editor.answer = SAVE
  assert.equal(await r.commit('--amend'), true)
  assert.deepEqual([editor.asked, r.committed('a.txt'), doc.isDirty], [[], BASE, true])

  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  assert.equal(await r.commit('--amend'), true)
  assert.deepEqual([r.committed('a.txt'), r.count()], ['typed\n', 1])
})

test('a merge commit takes what was typed in a resolved file', async (t) => {
  const r = await startRepo(t)
  git(r.repo, 'checkout', '-qb', 'other')
  await writeFile(r.at('a.txt'), 'theirs\n')
  await writeFile(r.at('b.txt'), 'theirs\n')
  git(r.repo, 'commit', '-qam', 'theirs')
  git(r.repo, 'checkout', '-q', 'main')
  await writeFile(r.at('a.txt'), 'ours\n')
  git(r.repo, 'commit', '-qam', 'ours')
  assert.throws(() => git(r.repo, 'merge', 'other'))
  await writeFile(r.at('a.txt'), 'both\n')
  git(r.repo, 'add', 'a.txt')
  type(r.at('a.txt'), 'both\ntyped\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.deepEqual([r.committed('a.txt'), r.committed('b.txt')], ['both\ntyped\n', 'theirs\n'])
  assert.equal(git(r.repo, 'log', '-1', '--format=%P').trim().split(' ').length, 2)
})

test('a merge commit takes what was typed in a file settled as this side had it', async (t) => {
  const r = await startRepo(t)
  git(r.repo, 'checkout', '-qb', 'other')
  for (const file of ['a.txt', 'b.txt']) await writeFile(r.at(file), 'theirs\n')
  git(r.repo, 'commit', '-qam', 'theirs')
  git(r.repo, 'checkout', '-q', 'main')
  await writeFile(r.at('a.txt'), 'ours\n')
  git(r.repo, 'commit', '-qam', 'ours')
  assert.throws(() => git(r.repo, 'merge', 'other'))
  git(r.repo, 'checkout', '--ours', '--', 'a.txt')
  git(r.repo, 'add', 'a.txt')
  type(r.at('a.txt'), 'ours\ntyped\n')
  type(r.at('dir/c.txt'), 'typed\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.match(editor.asked[0], /^a\.txt\n\n/)
  assert.equal(r.committed('a.txt'), 'ours\ntyped\n')

  // Git still knows of that conflict after the merge; the next commit has nothing to do with it.
  await writeFile(r.at('b.txt'), 'staged\n')
  git(r.repo, 'add', 'b.txt')
  type(r.at('a.txt'), 'typed again\n')
  assert.equal(await r.commit(), true)
  assert.equal(editor.asked.length, 1)
})

/** A rebase that stopped on a conflict in a.txt, which is settled and committed since. */
const settleInRebase = async (r: Repo, ...flags: string[]): Promise<void> => {
  git(r.repo, 'checkout', '-qb', 'topic')
  await writeFile(r.at('a.txt'), 'topic\n')
  git(r.repo, 'commit', '-qam', 'topic')
  git(r.repo, 'checkout', '-q', 'main')
  await writeFile(r.at('a.txt'), 'main\n')
  git(r.repo, 'commit', '-qam', 'main')
  git(r.repo, 'checkout', '-q', 'topic')
  assert.throws(() => git(r.repo, 'rebase', ...flags, 'main'))
  await writeFile(r.at('a.txt'), 'both\n')
  git(r.repo, 'add', 'a.txt')
  git(r.repo, 'commit', '-qm', 'settled')
}

/** Commits dir/c.txt in the middle of a rebase, with something typed in a.txt. */
const commitOnlyC = async (r: Repo): Promise<void> => {
  assert.ok(existsSync(r.at('.git/rebase-merge')))
  await writeFile(r.at('dir/c.txt'), 'staged\n')
  git(r.repo, 'add', 'dir/c.txt')
  const doc = type(r.at('a.txt'), 'both\ntyped\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.deepEqual([editor.asked, doc.isDirty], [[], true])
  assert.equal(git(r.repo, 'diff', '--name-only', 'HEAD~'), 'dir/c.txt\n')
}

test('a conflict that a rebase has already committed is no part of the next commit', async (t) => {
  const r = await startRepo(t)
  await settleInRebase(r)
  await commitOnlyC(r)
})

test('nor is it when the rebase goes on and stops on a command that fails', async (t) => {
  const r = await startRepo(t)
  await settleInRebase(r, '--exec', 'false')
  assert.throws(() => git(r.repo, 'rebase', '--continue'))
  await commitOnlyC(r)
})

test('only files of the repository that commits count, however they were opened', async (t) => {
  const r = await startRepo(t)
  const nested = r.at('nested')
  const link = path.join(r.root, 'link')
  await symlink(r.repo, link)
  for (const repo of [path.join(r.root, 'second'), nested]) {
    git(r.root, 'init', '-q', repo)
    await writeFile(path.join(repo, 'a.txt'), 'staged\n')
    git(repo, 'add', 'a.txt')
    type(path.join(repo, 'a.txt'), 'typed\n')
  }
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  type(path.join(r.root, 'gone', 'a.txt'), 'typed\n')
  assert.equal(await r.ask(), true)
  assert.deepEqual(editor.asked, [])

  type(path.join(link, 'a.txt'), 'typed\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.equal(editor.asked.length, 1)
  assert.equal(r.committed('a.txt'), 'typed\n')
  assert.equal(git(nested, 'show', ':a.txt'), 'staged\n')
})

test('a file opened through a symbolic link to it is the file the link leads to', async (t) => {
  const r = await startRepo(t)
  await symlink('../a.txt', r.at('dir/link.txt'))
  git(r.repo, 'add', '-A')
  git(r.repo, 'commit', '-qm', 'link')
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  type(r.at('dir/link.txt'), 'staged\ntyped\n')
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.match(editor.asked[0], /^a\.txt\n\n/)
  assert.deepEqual([r.committed('a.txt'), r.status()], ['staged\ntyped\n', ''])
})

test('links are followed to the end, from the folder a file is really in', async (t) => {
  const r = await startRepo(t)
  await mkdir(r.at('sub/deep'), { recursive: true })
  await writeFile(r.at('sub/a.txt'), BASE)
  await symlink('sub/deep', r.at('dlink'))
  await symlink('../a.txt', r.at('sub/deep/link.txt'))
  await symlink('dlink/link.txt', r.at('link.txt'))
  await symlink(r.repo, path.join(r.root, 'opened'))
  git(r.repo, 'add', '-A')
  git(r.repo, 'commit', '-qm', 'links')
  for (const file of ['dlink/link.txt', 'link.txt', '../opened/dlink/link.txt']) {
    Object.assign(editor, { docs: [], asked: [], answer: SAVE })
    await writeFile(r.at('a.txt'), `staged for ${file}\n`)
    git(r.repo, 'add', 'a.txt')
    type(r.at(file), `typed in ${file}\n`)
    assert.equal(await r.ask(), true)
    assert.deepEqual(editor.asked, [], file)

    await writeFile(r.at('sub/a.txt'), `staged for ${file}\n`)
    git(r.repo, 'add', 'sub/a.txt')
    assert.equal(await r.commit(), true)
    assert.match(editor.asked[0], /^sub\/a\.txt\n\n/, file)
    assert.equal(r.committed('sub/a.txt'), `typed in ${file}\n`)
    assert.equal(r.status(), '')
  }
})

test("the setting of VS Code's Git decides when to ask", async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('a.txt'), 'staged\n')
  git(r.repo, 'add', 'a.txt')
  type(r.at('a.txt'), 'typed\n')
  editor.answer = COMMIT
  const asks = async (setting: unknown, all: boolean): Promise<boolean> => {
    editor.asked = []
    editor.setting = setting
    assert.equal(await r.ask(all), true)
    return editor.asked.length > 0
  }
  assert.deepEqual([await asks('always', false), await asks('always', true)], [true, true])
  assert.deepEqual([await asks('staged', false), await asks('staged', true)], [true, false])
  assert.deepEqual([await asks('never', false), await asks('never', true)], [false, false])
  // As it was written once, and as VS Code's Git still reads it.
  assert.deepEqual([await asks(false, false), await asks(true, false)], [false, true])
  // VS Code's Git extension is off, and its settings with it: ask, as its default is.
  assert.equal(await asks(undefined, false), true)
})

test('a notebook is a file too', async (t) => {
  const r = await startRepo(t)
  await writeFile(r.at('n.ipynb'), '{}')
  git(r.repo, 'add', 'n.ipynb')
  editor.notebooks = [type(r.at('n.ipynb'), '{"cells":[]}')]
  editor.docs = []
  editor.answer = SAVE
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('n.ipynb'), '{"cells":[]}')
})
