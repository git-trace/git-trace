// Parsers for branches, remotes and tags, run over hand-written for-each-ref output.
import { assert, test } from 'orca/testing'
import { REF_FORMAT, parseRefs, parseTrack, splitRemoteName } from './branches.parse.ts'

const US = '\x1f'
// Field order: HEAD marker, refname, sha, commit time, upstream, track, subject.
const line = (...fields: string[]): string => fields.join(US)

test('REF_FORMAT lists seven fields in the order the parser reads them', () => {
  const parts = REF_FORMAT.split('%1f')
  assert.equal(parts.length, 7)
  assert.equal(parts[0], '%(HEAD)')
  assert.equal(parts[1], '%(refname)')
  assert.equal(parts[6], '%(contents:subject)')
})

test('parseTrack reads ahead, behind and gone', () => {
  assert.deepEqual(parseTrack('ahead 4, behind 7'), { ahead: 4, behind: 7, gone: false })
  assert.deepEqual(parseTrack('behind 1'), { ahead: 0, behind: 1, gone: false })
  const stale = parseTrack('  gone')
  assert.equal(stale.gone, true)
  assert.equal(stale.ahead + stale.behind, 0)
  assert.deepEqual(parseTrack(''), { ahead: 0, behind: 0, gone: false })
})

test('splitRemoteName prefers the longest configured remote', () => {
  const expected = { remote: 'corp/eu', branch: 'rel/9' }
  assert.deepEqual(splitRemoteName('corp/eu/rel/9', ['corp', 'corp/eu']), expected)
  assert.deepEqual(splitRemoteName('corp/eu/rel/9', ['corp/eu', 'corp']), expected)
})

test('splitRemoteName falls back to the first slash, then to the bare name', () => {
  assert.deepEqual(splitRemoteName('upstream/fix/y'), { remote: 'upstream', branch: 'fix/y' })
  assert.deepEqual(splitRemoteName('upstream/fix/y', ['origin']), {
    remote: 'upstream',
    branch: 'fix/y',
  })
  assert.deepEqual(splitRemoteName('lonely'), { remote: 'lonely', branch: 'lonely' })
})

test('parseRefs sorts refs into locals, remotes and tags', () => {
  const output = [
    line('*', 'refs/heads/develop', 'a1', '1700', 'origin/develop', 'ahead 3, behind 2', 'wip'),
    line(' ', 'refs/heads/fix/login', 'b2', '1600', '', '', 'patch'),
    line(' ', 'refs/remotes/origin/develop', 'a0', '1650', '', '', 'older'),
    line(' ', 'refs/remotes/origin/HEAD', 'a0', '1650', '', '', ''),
    line(' ', 'refs/tags/v2.0', 'c3', '900', '', '', ''),
    '',
  ].join('\n')
  const refs = parseRefs(output, ['origin'])

  assert.equal(refs.locals.length, 2)
  assert.deepEqual(refs.locals[0], {
    name: 'develop',
    sha: 'a1',
    upstream: 'origin/develop',
    ahead: 3,
    behind: 2,
    gone: false,
    current: true,
    date: 1700,
    subject: 'wip',
  })
  assert.equal(refs.locals[1].upstream, null)
  assert.equal(refs.locals[1].current, false)

  assert.equal(refs.remotes.length, 1)
  assert.deepEqual(refs.remotes[0], {
    name: 'origin/develop',
    remote: 'origin',
    branch: 'develop',
    sha: 'a0',
    date: 1650,
    subject: 'older',
  })
  assert.deepEqual(refs.tags, [{ name: 'v2.0', sha: 'c3', date: 900 }])
})

test('parseRefs tolerates a missing subject and an unreadable date', () => {
  const refs = parseRefs(line(' ', 'refs/heads/odd', 'd4', 'nope', '', ''), [])
  assert.equal(refs.locals[0].date, 0)
  assert.equal(refs.locals[0].subject, '')
})
