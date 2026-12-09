// Log, name-status and numstat parsers over recorded git output.
import { assert, test } from 'orca/testing'
import { parseDecoration, parseLog, parseNameStatus, parseNumstat } from './log.parse.ts'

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

test('numstat counts by new path, binary as null, renames included', () => {
  const out = '3\t1\tsrc/a.ts\0-\t-\timg.png\0' + '2\t0\t\0old/b.ts\0new/b.ts\0'
  const m = parseNumstat(out)
  assert.deepEqual(m.get('src/a.ts'), { add: 3, del: 1 })
  assert.deepEqual(m.get('img.png'), { add: null, del: null })
  assert.deepEqual(m.get('new/b.ts'), { add: 2, del: 0 })
  assert.equal(m.size, 3)
})
