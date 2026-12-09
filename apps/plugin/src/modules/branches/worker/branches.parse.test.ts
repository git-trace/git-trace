// Branch, remote and tag parsers over recorded git output.
import { assert, test } from 'orca/testing'
import { parseRefs, splitRemoteName } from './branches.parse.ts'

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
