// Grouping, filtering and arrow-key stepping of the project switcher.
import { assert, test } from 'orca/testing'
import type { WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { groupWorkspaces, NON_GIT_GROUP, stepToPickable } from './switcher-groups.utils.ts'

const ws = (
  name: string,
  project: string | null,
  extra: Partial<WorkspaceEntry> = {},
): WorkspaceEntry => ({
  id: `${project}/${name}`,
  kind: 'worktree',
  name,
  path: `/p/${project}/${name}`,
  branch: null,
  git: project !== null,
  project,
  root: null,
  main: false,
  ...extra,
})

test('groups are ordered: current project, other Git projects, then plain folders', () => {
  const list = [ws('notes', null), ws('a', 'zeta'), ws('b', 'alpha'), ws('c', 'mid')]
  const groups = groupWorkspaces(list, '', 'mid')
  assert.deepEqual(
    groups.map((g) => g.project),
    ['mid', 'alpha', 'zeta', NON_GIT_GROUP],
  )
})

test('inside a group the main worktree leads and names sort naturally', () => {
  const list = [ws('wt10', 'p'), ws('wt2', 'p'), ws('root', 'p', { main: true })]
  const [group] = groupWorkspaces(list, '', null)
  assert.deepEqual(
    group.members.map((w) => w.name),
    ['root', 'wt2', 'wt10'],
  )
})

test('every word of the query must match project, name or branch', () => {
  const list = [ws('fix', 'shop', { branch: 'bugfix/cart' }), ws('main', 'shop'), ws('x', 'blog')]
  assert.deepEqual(
    groupWorkspaces(list, 'shop cart', null).flatMap((g) => g.members.map((w) => w.name)),
    ['fix'],
  )
  assert.deepEqual(
    groupWorkspaces(list, '  BLOG ', null).map((g) => g.project),
    ['blog'],
  )
  assert.deepEqual(groupWorkspaces(list, 'nothing', null), [])
})

test('arrow keys skip entries that are not Git and wrap around', () => {
  const items = [ws('a', 'p'), ws('plain', null), ws('b', 'p')]
  assert.equal(stepToPickable(items, 0, 1), 2)
  assert.equal(stepToPickable(items, 2, 1), 0)
  assert.equal(stepToPickable(items, 0, -1), 2)
  assert.equal(stepToPickable([ws('plain', null)], 0, 1), null)
})
