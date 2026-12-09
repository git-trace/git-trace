// Parsers over recorded git output.
import { assert, test } from 'orca/testing'
import {
  parseMergeTreeNames,
  parseNumstat,
  parseWorktreeList,
  parseDecoration,
  parseLog,
  parseNameStatus,
  parseRefs,
  parseStatus,
  splitRemoteName,
} from './git-parse.ts'

test('reads decorations with the current branch, remotes and tags', () => {
  assert.deepEqual(
    parseDecoration(
      'HEAD -> refs/heads/main, refs/remotes/origin/main, refs/remotes/origin/HEAD, tag: refs/tags/v1',
    ),
    [
      { type: 'local', name: 'main', current: true },
      { type: 'remote', name: 'origin/main' },
      { type: 'tag', name: 'v1' },
    ],
  )
})

test('splits remote names on the longest known remote', () => {
  assert.deepEqual(splitRemoteName('team/a/feature/x', ['team', 'team/a']), {
    remote: 'team/a',
    branch: 'feature/x',
  })
  assert.deepEqual(splitRemoteName('origin/main'), { remote: 'origin', branch: 'main' })
})

test('reads refs with tracking counts', () => {
  const out = [
    'refs/heads/main\x1fabc\x1forigin/main\x1fahead 2, behind 1\x1f*\x1f100\x1fmsg',
    'refs/remotes/origin/HEAD\x1fabc\x1f\x1f\x1f\x1f100\x1f',
    'refs/tags/v1\x1fdef\x1f\x1f\x1f\x1f50\x1f',
  ].join('\n')
  const refs = parseRefs(out, ['origin'])
  assert.equal(refs.locals[0].ahead, 2)
  assert.equal(refs.locals[0].behind, 1)
  assert.equal(refs.locals[0].current, true)
  assert.equal(refs.remotes.length, 0)
  assert.equal(refs.tags[0].name, 'v1')
})

test('reads log records and name-status with renames', () => {
  const log = parseLog(
    '\n' +
      ['a'.repeat(40), 'b'.repeat(40), 'Ann', 'a@x', '10', '', 'subject'].join('\x1f') +
      '\x1e',
  )
  assert.equal(log[0].time, 10_000)
  assert.deepEqual(log[0].parents, ['b'.repeat(40)])
  assert.deepEqual(parseNameStatus('M\0a.ts\0R100\0old.ts\0new.ts\0'), [
    { status: 'M', path: 'a.ts' },
    { status: 'R', path: 'new.ts', oldPath: 'old.ts' },
  ])
})

test('reads porcelain v2 status with spaces, renames and conflicts', () => {
  const out = [
    '# branch.oid 1234',
    '# branch.head main',
    '# branch.upstream origin/main',
    '# branch.ab +1 -2',
    '1 .M N... 100644 100644 100644 a b my file.ts',
    '2 R. N... 100644 100644 100644 a b R100 new.ts',
    'old.ts',
    'u UU N... 100644 100644 100644 100644 a b c both.ts',
    '? notes.md',
    '',
  ].join('\0')
  const st = parseStatus(out)
  assert.equal(st.ahead, 1)
  assert.equal(st.behind, 2)
  assert.deepEqual(
    st.files.map((f) => [f.path, f.kind, f.oldPath ?? '']),
    [
      ['my file.ts', 'changed', ''],
      ['new.ts', 'changed', 'old.ts'],
      ['both.ts', 'conflict', ''],
      ['notes.md', 'untracked', ''],
    ],
  )
})

test('numstat counts by new path, binary as null, renames included', () => {
  const out = '3\t1\tsrc/a.ts\0-\t-\timg.png\0' + '2\t0\t\0old/b.ts\0new/b.ts\0'
  const m = parseNumstat(out)
  assert.deepEqual(m.get('src/a.ts'), { add: 3, del: 1 })
  assert.deepEqual(m.get('img.png'), { add: null, del: null })
  assert.deepEqual(m.get('new/b.ts'), { add: 2, del: 0 })
  assert.equal(m.size, 3)
})

test('worktree list blocks: branch, detached and prunable entries', () => {
  const out =
    'worktree /r/main\nHEAD aaa\nbranch refs/heads/main\n\n' +
    'worktree /r/wt a\nHEAD bbb\ndetached\n\n' +
    'worktree /r/gone\nHEAD ccc\nbranch refs/heads/old\nprunable gitdir file points to non-existent location\n'
  const list = parseWorktreeList(out)
  assert.deepEqual(
    list.map((w) => [w.path, w.head, w.branch, w.prunable]),
    [
      ['/r/main', 'aaa', 'main', false],
      ['/r/wt a', 'bbb', null, false],
      ['/r/gone', 'ccc', 'old', true],
    ],
  )
})

test('merge-tree names: the tree id line, then each conflicted path once', () => {
  assert.deepEqual(parseMergeTreeNames('abc123\n'), [])
  assert.deepEqual(parseMergeTreeNames('abc123\na.txt\na.txt\nsrc/b.ts\n\nmessages'), [
    'a.txt',
    'src/b.ts',
  ])
})
