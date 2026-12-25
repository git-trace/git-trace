// Which ref of the remote the push refspecs of a config send a branch to.
import { assert, test } from 'orca/testing'
import { destinationOf } from './push-refspec.ts'

const FOO = 'refs/heads/foo'

test('a refspec about the branch says where it goes', () => {
  for (const [spec, to] of [
    ['foo', FOO],
    ['refs/heads/foo', FOO],
    ['foo:bar', 'refs/heads/bar'],
    ['refs/heads/foo:refs/for/main', 'refs/for/main'],
    ['+refs/heads/foo:refs/heads/bar', 'refs/heads/bar'],
    ['refs/heads/*', FOO],
    ['refs/heads/*:refs/heads/dev/*', 'refs/heads/dev/foo'],
    ['refs/heads/f*o:refs/heads/x/*-y', 'refs/heads/x/o-y'],
    [':', FOO],
  ])
    assert.equal(destinationOf([spec], 'foo', false), to, spec)
})

test('a refspec about something else leaves the branch alone', () => {
  for (const spec of [
    'main',
    'refs/heads/main:refs/heads/foo',
    'refs/heads/feature/*',
    'refs/tags/*',
    ':refs/heads/foo',
    'refs/heads/foo-*',
  ])
    assert.equal(destinationOf([spec], 'foo', true), null, spec)
  assert.equal(destinationOf([], 'foo', true), null)
})

test('HEAD means the checked-out branch only', () => {
  for (const spec of ['HEAD:refs/for/main', '@:refs/for/main']) {
    assert.equal(destinationOf([spec], 'foo', true), 'refs/for/main')
    assert.equal(destinationOf([spec], 'foo', false), null)
  }
  assert.equal(destinationOf(['HEAD'], 'foo', true), FOO)
})

test('the first refspec about the branch counts, and an exclusion takes it out of all of them', () => {
  const specs = ['refs/heads/main', 'refs/heads/f*:refs/heads/a/*', 'refs/heads/*:refs/heads/b/*']
  assert.equal(destinationOf(specs, 'foo', false), 'refs/heads/a/oo')
  assert.equal(destinationOf([...specs, '^refs/heads/f*'], 'foo', false), null)
  assert.equal(destinationOf([...specs, '^refs/heads/f*'], 'bar', false), 'refs/heads/b/bar')
})
