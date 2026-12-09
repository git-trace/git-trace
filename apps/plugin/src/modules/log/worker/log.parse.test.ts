// Log records, decorations, commit details, name-status and numstat over recorded git output.
import { assert, test } from 'orca/testing'
import { FS, RS } from '../../../core/worker/git-format.ts'
import {
  parseDecoration,
  parseDetails,
  parseLog,
  parseNameStatus,
  parseNumstat,
} from './log.parse.ts'

const FIRST = '1'.repeat(40)
const SECOND = '2'.repeat(40)

test('decoration: current branch, remote twin, tag and detached HEAD', () => {
  const refs = parseDecoration(
    'HEAD -> refs/heads/trunk, refs/remotes/upstream/trunk, refs/remotes/upstream/HEAD, tag: refs/tags/v2.0, refs/heads/wip',
  )
  assert.deepEqual(refs, [
    { type: 'local', name: 'trunk', current: true },
    { type: 'remote', name: 'upstream/trunk' },
    { type: 'tag', name: 'v2.0' },
    { type: 'local', name: 'wip', current: false },
  ])
  assert.deepEqual(parseDecoration('HEAD, refs/heads/x'), [
    { type: 'head', name: 'HEAD' },
    { type: 'local', name: 'x', current: false },
  ])
  assert.deepEqual(parseDecoration(''), [])
  assert.deepEqual(parseDecoration('refs/stash'), [{ type: 'other', name: 'refs/stash' }])
})

test('log records: one commit per record, parents split, time in milliseconds', () => {
  const record = (hash: string, parents: string, subject: string) =>
    RS + ['Dana', 'dana@example.org', '1700000000', hash, parents, '', subject].join(FS) + '\n'
  const commits = parseLog(
    record(FIRST, SECOND + ' ' + 'c'.repeat(40), 'merge it') + record(SECOND, '', 'root'),
  )
  assert.equal(commits.length, 2)
  assert.deepEqual(commits[0].parents, [SECOND, 'c'.repeat(40)])
  assert.equal(commits[0].time, 1_700_000_000_000)
  assert.equal(commits[0].subject, 'merge it')
  assert.deepEqual(commits[1].parents, [])
  assert.equal(commits[1].author, 'Dana')
  assert.equal(commits[1].email, 'dana@example.org')
  assert.deepEqual(parseLog(''), [])
})

test('log records: a chunk without a full hash is dropped', () => {
  assert.deepEqual(parseLog(RS + ['x', 'y', '5', 'abc', '', '', 's'].join(FS) + '\n'), [])
})

test('details: committer fields, refs and a message that holds the separator', () => {
  const out = [
    FIRST,
    '1700000000',
    'Eli',
    'eli@example.org',
    '1700000100',
    'Fay',
    'fay@example.org',
    SECOND,
    'HEAD -> refs/heads/main',
    'Title\n\nBody line' + FS + 'tail\n\n',
  ].join(FS)
  const d = parseDetails(out)
  assert.equal(d.hash, FIRST)
  assert.equal(d.committer, 'Fay')
  assert.equal(d.committerEmail, 'fay@example.org')
  assert.equal(d.time, 1_700_000_000_000)
  assert.equal(d.commitTime, 1_700_000_100_000)
  assert.deepEqual(d.parents, [SECOND])
  assert.deepEqual(d.refs, [{ type: 'local', name: 'main', current: true }])
  assert.equal(d.message, 'Title\n\nBody line' + FS + 'tail')
})

test('name-status: plain entries, a rename and a copy', () => {
  assert.deepEqual(
    parseNameStatus('A\0new.txt\0D\0gone.txt\0R087\0was.md\0is.md\0C100\0src.c\0dup.c\0'),
    [
      { status: 'A', path: 'new.txt' },
      { status: 'D', path: 'gone.txt' },
      { status: 'R', path: 'is.md', oldPath: 'was.md' },
      { status: 'C', path: 'dup.c', oldPath: 'src.c' },
    ],
  )
  assert.deepEqual(parseNameStatus(''), [])
})

test('numstat: counts by new path, binary as null, a rename takes its new path', () => {
  const counts = parseNumstat(
    '7\t2\tlib/x.rs\0-\t-\tlogo.bin\0' + '0\t0\t\0docs/old.md\0docs/new.md\0',
  )
  assert.deepEqual(counts.get('lib/x.rs'), { add: 7, del: 2 })
  assert.deepEqual(counts.get('logo.bin'), { add: null, del: null })
  assert.deepEqual(counts.get('docs/new.md'), { add: 0, del: 0 })
  assert.equal(counts.has('docs/old.md'), false)
  assert.equal(counts.size, 3)
})
