// What the panel may send to git: names, revisions, path lists and stash entries.
import { assert, test } from 'orca/testing'
import { assertPaths, assertRefName, assertRev, assertStash, OPERATIONS } from './git-guards.ts'

test('ref names: ordinary names pass, option-like and malformed ones are refused', () => {
  for (const ok of ['main', 'feature/login-form', 'v1.2.3', 'ünï/ok']) {
    assert.equal(assertRefName(ok), ok)
  }
  const bad = [
    '',
    '   ',
    '-x',
    '--orphan',
    'a b',
    'a..b',
    'x.lock',
    'a~1',
    'a^',
    'a:b',
    'a?',
    'a*',
    'a[b',
    'a\\b',
    'a\tb',
    'a\x7fb',
  ]
  for (const name of bad) assert.throws(() => assertRefName(name), /Invalid name|Missing name/)
  for (const value of [undefined, null, 5, {}]) assert.throws(() => assertRefName(value), /Missing/)
})

test('the error names what was being checked', () => {
  assert.throws(() => assertRefName('-x', 'branch'), /Invalid branch: -x/)
  assert.throws(() => assertRefName('', 'tag'), /Missing tag/)
})

test('revisions: hashes, refs and ranges pass; options, blanks and non-strings do not', () => {
  for (const ok of ['HEAD', 'abc123', 'main..topic', 'HEAD~3', 'origin/main']) {
    assert.equal(assertRev(ok), ok)
  }
  for (const bad of ['', '-n', '--all', 'a b', 'a\nb', 'a\u0000b', 7, null, undefined]) {
    assert.throws(() => assertRev(bad), /Invalid revision/)
  }
})

test('path lists: only arrays of non-empty strings', () => {
  assert.deepEqual(assertPaths(['a.txt', 'dir/b c.txt']), ['a.txt', 'dir/b c.txt'])
  assert.deepEqual(assertPaths([]), [])
  for (const bad of ['a.txt', [''], [1], ['a', null], undefined, {}]) {
    assert.throws(() => assertPaths(bad), /Invalid path list/)
  }
})

test('stash entries: only stash@{n} with up to five digits', () => {
  assert.equal(assertStash('stash@{0}'), 'stash@{0}')
  assert.equal(assertStash('stash@{12345}'), 'stash@{12345}')
  for (const bad of ['stash@{}', 'stash@{123456}', 'stash@{0}; rm', 'HEAD', '', 3, null]) {
    assert.throws(() => assertStash(bad), /Invalid stash entry/)
  }
})

test('the operations list is the one git can leave in progress', () => {
  assert.deepEqual([...OPERATIONS], ['merge', 'rebase', 'am', 'cherry-pick', 'revert'])
})
