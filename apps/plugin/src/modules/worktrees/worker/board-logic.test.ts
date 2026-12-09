// The git version gate and the overlap matching of the worktree board.
import { assert, test } from 'orca/testing'
import type { BoardRow } from '#src/modules/worktrees/worktrees.types.ts'
import {
  attachOverlaps,
  orderRows,
  supportsMergeTreeWrite,
  type MeasuredRow,
} from './board-logic.ts'

const row = (name: string, extra: Partial<BoardRow> = {}): BoardRow => ({
  path: `/w/${name}`,
  name,
  workspaceId: null,
  agent: null,
  branch: name,
  head: 'h',
  isBase: false,
  ahead: 1,
  behind: 0,
  mergeBase: 'm',
  upstream: null,
  upAhead: 0,
  upBehind: 0,
  dirty: 0,
  lastTime: 0,
  lastSubject: '',
  conflicts: [],
  overlaps: [],
  ...extra,
})

const measured = (name: string, files: string[], extra: Partial<BoardRow> = {}): MeasuredRow => ({
  row: row(name, extra),
  changed: new Set(files),
})

test('merge-tree --write-tree needs git 2.38 or newer', () => {
  assert.equal(supportsMergeTreeWrite('git version 2.38.0'), true)
  assert.equal(supportsMergeTreeWrite('git version 2.43.1\n'), true)
  assert.equal(supportsMergeTreeWrite('git version 3.0.1'), true)
  assert.equal(supportsMergeTreeWrite('git version 2.37.9'), false)
  assert.equal(supportsMergeTreeWrite('git version 1.99.0'), false)
  assert.equal(supportsMergeTreeWrite('no digits here'), false)
})

test('worktrees touching the same file point at each other; the base is left out', () => {
  const a = measured('alpha', ['x.ts', 'y.ts'])
  const b = measured('beta', ['y.ts', 'z.ts'])
  const c = measured('gamma', ['q.ts'])
  const base = measured('main', ['y.ts'], { isBase: true })
  attachOverlaps([a, b, c, base])
  assert.deepEqual(a.row.overlaps, [{ name: 'beta', files: ['y.ts'], count: 1 }])
  assert.deepEqual(b.row.overlaps, [{ name: 'alpha', files: ['y.ts'], count: 1 }])
  assert.deepEqual([c.row.overlaps, base.row.overlaps], [[], []])
})

test('a long shared list is cut to five names but keeps the full count', () => {
  const files = ['1', '2', '3', '4', '5', '6', '7']
  const a = measured('alpha', files)
  const b = measured('beta', files)
  attachOverlaps([a, b])
  assert.equal(a.row.overlaps[0].files.length, 5)
  assert.equal(a.row.overlaps[0].count, 7)
})

test('rows are ordered base first, then newest activity', () => {
  const ordered = orderRows([
    row('old', { lastTime: 10 }),
    row('new', { lastTime: 99 }),
    row('trunk', { isBase: true, lastTime: 1 }),
  ])
  assert.deepEqual(
    ordered.map((r) => r.name),
    ['trunk', 'new', 'old'],
  )
})
