// The branch tree rows: sections, folders, favourites and the search filter.
import { assert, test } from 'orca/testing'
import type { Branches } from '#src/modules/branches/branches.types.ts'
import { treeRows, type TreeOptions } from './branch-tree.utils.ts'

const local = (name: string, current = false) => ({
  name,
  sha: 'f00',
  upstream: null,
  ahead: 0,
  behind: 0,
  gone: false,
  current,
  date: 10,
  subject: '',
})
const remote = (rem: string, branch: string) => ({
  name: `${rem}/${branch}`,
  remote: rem,
  branch,
  sha: 'f01',
  date: 10,
  subject: '',
})

const sample: Branches = {
  head: { branch: 'trunk', sha: '1234567890' },
  locals: [
    local('zeta'),
    local('trunk', true),
    local('ui/panel'),
    local('ui/menu'),
    local('hotfix'),
    local('v10'),
    local('v2'),
  ],
  remotes: [remote('origin', 'trunk'), remote('origin', 'ui/panel'), remote('mirror', 'trunk')],
  tags: [
    { name: 'r1', sha: 'aa', date: 5 },
    { name: 'r2', sha: 'bb', date: 9 },
  ],
  remotesList: ['origin', 'mirror', 'idle'],
}

const options = (extra: Partial<TreeOptions> = {}): TreeOptions => ({
  query: '',
  collapsed: new Set<string>(),
  isFavorite: () => false,
  ...extra,
})

const keys = (rows: { key: string }[]): string[] => rows.map((r) => r.key)

test('returns nothing without data', () => {
  assert.deepEqual(treeRows(null, options()), [])
})

test('lists HEAD, then the current branch, then folders before plain branches', () => {
  const rows = treeRows(sample, options({ collapsed: new Set(['remote', 'tags']) }))
  assert.deepEqual(keys(rows), [
    'head',
    'local',
    'local:trunk',
    'local/ui',
    'local:ui/menu',
    'local:ui/panel',
    'local:hotfix',
    'local:v2',
    'local:v10',
    'local:zeta',
    'remote',
    'tags',
  ])
  const folder = rows.find((r) => r.key === 'local/ui')
  assert.equal(folder?.folder, true)
  assert.equal(folder?.depth, 1)
  assert.equal(rows.find((r) => r.key === 'local:ui/menu')?.label, 'menu')
  assert.equal(rows.find((r) => r.key === 'local:ui/menu')?.depth, 2)
})

test('labels a detached HEAD with the short hash', () => {
  const rows = treeRows({ ...sample, head: { branch: null, sha: '1234567890' } }, options())
  assert.equal(rows[0].label, 'HEAD (detached at 12345678)')
})

test('favourites join the current branch above the folders', () => {
  const rows = treeRows(
    sample,
    options({ isFavorite: (n) => n === 'zeta', collapsed: new Set(['remote', 'tags']) }),
  )
  const locals = keys(rows).filter((k) => k.startsWith('local:'))
  assert.deepEqual(locals.slice(0, 2), ['local:trunk', 'local:zeta'])
})

test('a collapsed section hides its children', () => {
  const rows = treeRows(sample, options({ collapsed: new Set(['local', 'remote', 'tags']) }))
  assert.deepEqual(keys(rows), ['head', 'local', 'remote', 'tags'])
  assert.equal(rows[1].open, false)
})

test('remotes show every configured remote, with its branches below', () => {
  const rows = treeRows(sample, options({ collapsed: new Set(['local', 'tags']) }))
  assert.deepEqual(keys(rows).slice(2), [
    'remote',
    'remote/origin',
    'remote/origin/ui',
    'remote:origin/ui/panel',
    'remote:origin/trunk',
    'remote/mirror',
    'remote:mirror/trunk',
    'remote/idle',
    'tags',
  ])
  assert.equal(rows.find((r) => r.key === 'remote:origin/trunk')?.depth, 2)
})

test('tags come newest first and the section shows the count', () => {
  const rows = treeRows(sample, options())
  const section = rows.find((r) => r.key === 'tags')
  assert.equal(section?.label, 'Tags (2)')
  assert.deepEqual(
    rows.filter((r) => r.kind === 'tag').map((r) => r.label),
    ['r2', 'r1'],
  )
})

test('a search keeps matching rows, opens every folder and drops empty sections', () => {
  const rows = treeRows(
    sample,
    options({ query: ' PANEL ', collapsed: new Set(['local', 'remote']) }),
  )
  assert.deepEqual(keys(rows), [
    'local',
    'local/ui',
    'local:ui/panel',
    'remote',
    'remote/origin',
    'remote/origin/ui',
    'remote:origin/ui/panel',
    'remote/mirror',
    'remote/idle',
  ])
})
