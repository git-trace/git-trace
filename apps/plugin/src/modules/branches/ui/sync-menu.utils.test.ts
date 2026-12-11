// The sync menu's model: which entries can run, and what Pull from… and Push to… list.
import { assert, test } from 'orca/testing'
import type { Branches, LocalBranch } from '#src/modules/branches/branches.types.ts'
import { pullFromItems, pushToItems, syncAvailability } from './sync-menu.utils.ts'

const local = (name: string, extra: Partial<LocalBranch> = {}): LocalBranch => ({
  name,
  sha: 'a',
  upstream: null,
  ahead: 0,
  behind: 0,
  gone: false,
  current: false,
  date: 1,
  subject: '',
  ...extra,
})

const remote = (name: string, date: number) => {
  const [owner, ...rest] = name.split('/')
  return { name, remote: owner, branch: rest.join('/'), sha: 'b', date, subject: '' }
}

const repo = (extra: Partial<Branches> = {}): Branches => ({
  head: { branch: 'main', sha: 'a' },
  locals: [local('main', { current: true, upstream: 'origin/main' })],
  remotes: [remote('origin/main', 1), remote('origin/dev', 2)],
  tags: [],
  remotesList: ['origin'],
  ...extra,
})

test('with one remote everything but Push to… can run', () => {
  const can = syncAvailability(repo())
  assert.deepEqual(
    [can.pull.disabled, can.pullFrom.disabled, can.pushTo.disabled, can.fetch.disabled],
    [false, false, true, false],
  )
  assert.equal(can.pushTo.why, 'Only one remote: use Push')
  assert.equal(syncAvailability(repo({ remotesList: ['origin', 'fork'] })).pushTo.disabled, false)
})

test('without remotes, without an upstream or on a detached HEAD, entries say why they are off', () => {
  const bare = syncAvailability(repo({ remotesList: [], remotes: [] }))
  assert.equal(bare.fetch.why, 'This repository has no remotes')
  assert.equal(bare.pullFrom.why, 'This repository has no remotes')
  const untracked = syncAvailability(repo({ locals: [local('main', { current: true })] }))
  assert.equal(untracked.pull.why, 'No upstream branch: Push sets one')
  const detached = syncAvailability(repo({ head: { branch: null, sha: 'a' } }))
  assert.equal(detached.pull.disabled, true)
  assert.equal(detached.pullFrom.why, 'HEAD is detached: check out a branch first')
  assert.equal(syncAvailability(null).fetch.disabled, true)
})

test('Pull from… lists remote branches under their remote, newest first, upstream marked', () => {
  const items = pullFromItems(repo(), 10_000)
  assert.deepEqual(
    items.map((i) => [i.group, i.label, i.current]),
    [
      ['origin', 'origin/dev', false],
      ['origin', 'origin/main', true],
    ],
  )
  assert.deepEqual(items[0].value, {
    kind: 'remote',
    ref: 'origin/dev',
    remote: 'origin',
    branch: 'dev',
  })
})

test('Push to… lists every remote and marks the one of the upstream, even with a slash', () => {
  const data = repo({
    remotesList: ['team', 'team/a'],
    locals: [local('main', { current: true, upstream: 'team/a/main' })],
  })
  assert.deepEqual(
    pushToItems(data).map((i) => [i.label, i.current]),
    [
      ['team', false],
      ['team/a', true],
    ],
  )
})
