// Worktree list and merge-tree parsers over recorded git output.
import { assert, test } from 'orca/testing'
import { parseMergeTreeNames, parseWorktreeList } from './worktrees.parse.ts'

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
