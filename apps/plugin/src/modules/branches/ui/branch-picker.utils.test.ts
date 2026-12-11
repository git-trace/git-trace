// The branch picker's rows: actions first, groups newest first, the checked-out branch disabled.
import { assert, test } from 'orca/testing'
import type { Branches, LocalBranch } from '#src/modules/branches/branches.types.ts'
import { branchPickItems, fullRef } from './branch-picker.utils.ts'

const NOW = Date.UTC(2026, 11, 11)
const secondsAgo = (s: number): number => Math.floor(NOW / 1000) - s

const local = (name: string, extra: Partial<LocalBranch> = {}): LocalBranch => ({
  name,
  sha: 'a'.repeat(40),
  upstream: null,
  ahead: 0,
  behind: 0,
  gone: false,
  current: false,
  date: secondsAgo(3600),
  subject: `work on ${name}`,
  ...extra,
})

const data: Branches = {
  head: { branch: 'main', sha: 'a'.repeat(40) },
  locals: [
    local('main', { current: true, date: secondsAgo(7200), ahead: 2, behind: 1 }),
    local('feat/thumb', { date: secondsAgo(60) }),
  ],
  remotes: [
    {
      name: 'origin/main',
      remote: 'origin',
      branch: 'main',
      sha: 'b',
      date: secondsAgo(500),
      subject: 's',
    },
  ],
  tags: [{ name: 'v0.1.13', sha: 'c', date: secondsAgo(900) }],
  remotesList: ['origin'],
}

test('the checkout picker lists the actions, then branches newest first, remotes and tags', () => {
  const items = branchPickItems(data, '', 'checkout', NOW)
  assert.deepEqual(
    items.map((i) => `${i.group ?? '-'}:${i.label}`),
    [
      '-:Create new branch…',
      '-:Create new branch from…',
      '-:Checkout detached…',
      'Branches:feat/thumb',
      'Branches:main',
      'Remote branches:origin/main',
      'Tags:v0.1.13',
    ],
  )
  const main = items.find((i) => i.label === 'main')
  assert.equal(main?.disabled, true)
  assert.equal(main?.current, true)
  assert.equal(main?.description, '↑2 ↓1')
  assert.match(main?.detail ?? '', /^work on main · 2 h ago$/)
  assert.deepEqual(items.find((i) => i.label === 'origin/main')?.value, {
    kind: 'remote',
    ref: 'origin/main',
    remote: 'origin',
    branch: 'main',
  })
})

test('a typed name that is not a branch yet becomes "Create new branch \'name\'"', () => {
  const [create] = branchPickItems(data, ' feat/new ', 'checkout', NOW)
  assert.equal(create.label, "Create new branch 'feat/new'")
  assert.deepEqual(create.value, { kind: 'create', name: 'feat/new' })
  assert.equal(branchPickItems(data, 'main', 'checkout', NOW)[0].label, 'Create new branch…')
  assert.equal(branchPickItems(data, 'two words', 'checkout', NOW)[0].label, 'Create new branch…')
})

test('picks name their full ref, so a tag and a branch of the same name stay apart', () => {
  assert.equal(fullRef({ kind: 'tag', ref: 'v1' }), 'refs/tags/v1')
  assert.equal(fullRef({ kind: 'local', ref: 'v1' }), 'refs/heads/v1')
  assert.equal(
    fullRef({ kind: 'remote', ref: 'origin/v1', remote: 'origin', branch: 'v1' }),
    'refs/remotes/origin/v1',
  )
})

test('the ref picker has no actions and lets the checked-out branch be picked', () => {
  const items = branchPickItems(data, '', 'ref', NOW)
  assert.equal(items[0].label, 'feat/thumb')
  assert.equal(items.find((i) => i.label === 'main')?.disabled, undefined)
})
