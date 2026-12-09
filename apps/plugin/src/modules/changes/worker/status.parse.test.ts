// The status parser over hand-written porcelain v2 output.
import { assert, test } from 'orca/testing'
import { parseStatus } from './status.parse.ts'

const nul = (...records: string[]): string => records.join('\0') + '\0'

test('reads the branch headers', () => {
  const info = parseStatus(
    nul(
      '# branch.oid 9f8e7d',
      '# branch.head feature/login page',
      '# branch.upstream origin/feature/login page',
      '# branch.ab +4 -0',
    ),
  )
  assert.equal(info.oid, '9f8e7d')
  assert.equal(info.branch, 'feature/login page')
  assert.equal(info.upstream, 'origin/feature/login page')
  assert.equal(info.ahead, 4)
  assert.equal(info.behind, 0)
  assert.deepEqual(info.files, [])
})

test('a detached head and an unborn branch have no branch name and no oid', () => {
  const detached = parseStatus(nul('# branch.oid abc', '# branch.head (detached)'))
  assert.equal(detached.branch, null)
  assert.equal(detached.oid, 'abc')
  const unborn = parseStatus(nul('# branch.oid (initial)', '# branch.head main'))
  assert.equal(unborn.oid, null)
  assert.equal(unborn.branch, 'main')
  assert.equal(unborn.upstream, null)
})

test('keeps spaces inside paths and records both sides of a status pair', () => {
  const info = parseStatus(
    nul(
      '1 MD N... 100644 100644 000000 aaa bbb docs/read me.txt',
      '1 A. N... 000000 100644 100644 000 ccc src/new.ts',
    ),
  )
  assert.deepEqual(info.files, [
    { path: 'docs/read me.txt', index: 'M', worktree: 'D', kind: 'changed' },
    { path: 'src/new.ts', index: 'A', worktree: '.', kind: 'changed' },
  ])
})

test('a rename consumes the following record as the original path', () => {
  const info = parseStatus(
    nul('2 R. N... 100644 100644 100644 aaa bbb R100 new name.ts', 'old name.ts', '? stray file'),
  )
  assert.equal(info.files.length, 2)
  assert.equal(info.files[0].path, 'new name.ts')
  assert.equal(info.files[0].oldPath, 'old name.ts')
  assert.equal(info.files[0].index, 'R')
  assert.deepEqual(info.files[1], {
    path: 'stray file',
    index: '?',
    worktree: '?',
    kind: 'untracked',
  })
})

test('unmerged records are conflicts', () => {
  const info = parseStatus(nul('u AA N... 100644 100644 100644 100644 a1 b2 c3 lib/clash file.ts'))
  assert.deepEqual(info.files, [
    { path: 'lib/clash file.ts', index: 'A', worktree: 'A', kind: 'conflict' },
  ])
})

test('empty output and unknown records give an empty status', () => {
  assert.deepEqual(parseStatus('').files, [])
  assert.deepEqual(parseStatus(nul('! ignored.log', 'garbage')).files, [])
})
