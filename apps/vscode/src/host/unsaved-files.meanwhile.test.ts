// The question before a commit stays open for as long as the person likes, and the repository goes on
// changing: a terminal, an agent, auto save. What the index has when the answer comes is what counts.
import assert from 'node:assert/strict'
import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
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

/** a.txt and b.txt are staged, and more was typed in a.txt; `meanwhile` comes before the answer. */
const askAboutA = async (t: TestContext, answer: string, meanwhile: (r: Repo) => unknown) => {
  const r = await startRepo(t)
  for (const file of ['a.txt', 'b.txt']) await writeFile(r.at(file), 'ONE\ntwo\nTHREE\n')
  git(r.repo, 'add', '-A')
  type(r.at('a.txt'), 'ONE\ntwo\nTHREE\ntyped\n')
  editor.answer = answer
  editor.meanwhile = async () => meanwhile(r)
  return r
}

test('a file unstaged while the question is open is saved and stays out of the commit', async (t) => {
  const r = await askAboutA(t, SAVE, ({ repo }) => git(repo, 'reset', '-q', '--', 'a.txt'))
  assert.equal(await r.commit(), true)
  assert.deepEqual([r.committed('a.txt'), r.committed('b.txt')], [BASE, 'ONE\ntwo\nTHREE\n'])
  assert.equal(await readFile(r.at('a.txt'), 'utf8'), 'ONE\ntwo\nTHREE\ntyped\n')
  assert.equal(r.status(), ' M a.txt')
})

test('a part unstaged while the question is open stays out of the commit', async (t) => {
  const r = await askAboutA(t, SAVE, async ({ repo, root }) => {
    const blob = path.join(root, 'blob')
    await writeFile(blob, 'ONE\ntwo\nthree\n')
    const hash = git(repo, 'hash-object', '-w', blob).trim()
    git(repo, 'update-index', '--cacheinfo', `100644,${hash},a.txt`)
  })
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('a.txt'), 'ONE\ntwo\nthree\n')
  assert.equal(r.status(), ' M a.txt')
})

test('a new file unstaged while the question is open is not added again', async (t) => {
  const r = await askAboutA(t, SAVE, ({ repo }) => git(repo, 'reset', '-q', '--', 'new.txt'))
  await writeFile(r.at('new.txt'), 'new\n')
  git(r.repo, 'add', 'new.txt')
  type(r.at('new.txt'), 'new\ntyped\n')
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('a.txt'), 'ONE\ntwo\nTHREE\ntyped\n')
  assert.equal(r.status(), '?? new.txt')
})

test('nothing is committed when everything was unstaged while the question was open', async (t) => {
  for (const answer of [SAVE, COMMIT])
    for (const flags of [[], ['--amend']]) {
      const r = await askAboutA(t, answer, ({ repo }) => git(repo, 'reset', '-q'))
      const before = git(r.repo, 'rev-parse', 'HEAD')
      await assert.rejects(r.commit(...flags), /^Error: Nothing is staged any more/)
      assert.equal(git(r.repo, 'rev-parse', 'HEAD'), before)
      assert.equal(r.status(), ' M a.txt\n M b.txt')
    }
})

test('what auto save writes while the question is open still goes into the commit', async (t) => {
  const r = await askAboutA(t, SAVE, () => editor.docs[0].save())
  assert.equal(await r.commit(), true)
  assert.equal(r.committed('a.txt'), 'ONE\ntwo\nTHREE\ntyped\n')
  assert.equal(r.status(), '')
})

test('a file that cannot be saved stops the commit, and the next try has all that was typed', async (t) => {
  for (const fail of [async () => false, () => Promise.reject(new Error('read-only'))]) {
    let locked = true
    const r = await askAboutA(t, SAVE, () => undefined)
    type(r.at('b.txt'), 'typed\n', () => (locked ? fail() : Promise.resolve(true)))
    await assert.rejects(r.commit(), /^Error: Could not save b\.txt\. [^\n]*$/)
    assert.deepEqual([r.count(), r.status()], [1, 'M  a.txt\nM  b.txt'])

    locked = false
    assert.equal(await r.commit(), true)
    assert.match(editor.asked[1], /^b\.txt\n\n/)
    assert.equal(r.committed('a.txt'), 'ONE\ntwo\nTHREE\ntyped\n')
    assert.equal(r.committed('b.txt'), 'typed\n')
  }
})

test('files that were saved and could not be staged are named', async (t) => {
  const r = await askAboutA(t, SAVE, async ({ repo, at }) => {
    git(repo, 'reset', '-q', '--', 'b.txt')
    await writeFile(at('.git/index.lock'), '')
  })
  type(r.at('b.txt'), 'typed\n')
  // Staged in part: what is typed there stays out of the commit anyway.
  await writeFile(r.at('dir/c.txt'), 'staged\n')
  git(r.repo, 'add', 'dir/c.txt')
  await writeFile(r.at('dir/c.txt'), 'staged\nnot staged\n')
  type(r.at('dir/c.txt'), 'typed\n')
  await assert.rejects(r.commit(), /^Error: Saved, but not staged: a\.txt\. [^]*index\.lock/)
  await rm(r.at('.git/index.lock'))
  assert.deepEqual([r.count(), r.status()], [1, 'MM a.txt\n M b.txt\nMM dir/c.txt'])
})
