// The quick-pick model: matching, grouping and moving the highlight.
import { assert, test } from 'orca/testing'
import {
  type QuickPickItem,
  filterItems,
  firstHighlight,
  stepPickable,
  toRows,
} from './quick-pick.utils.ts'

const item = (
  label: string,
  extra: Partial<QuickPickItem<string>> = {},
): QuickPickItem<string> => ({
  label,
  value: label,
  ...extra,
})

const labels = (items: QuickPickItem<string>[]): string[] => items.map((i) => i.label)

test('every term of the query must be in the label, in any case and order', () => {
  const items = [item('feat/site-thumb'), item('fix/site-verify'), item('main')]
  assert.deepEqual(labels(filterItems(items, 'SITE')), ['feat/site-thumb', 'fix/site-verify'])
  assert.deepEqual(labels(filterItems(items, 'thumb feat')), ['feat/site-thumb'])
  assert.deepEqual(labels(filterItems(items, '   ')), labels(items))
})

test('always-shown items survive any query', () => {
  const items = [item('Create new branch…', { alwaysShow: true }), item('main')]
  assert.deepEqual(labels(filterItems(items, 'zzz')), ['Create new branch…'])
})

test('rows put each group under one header, in first-seen order, and skip empty groups', () => {
  const rows = toRows([
    item('new', {}),
    item('main', { group: 'Local' }),
    item('origin/main', { group: 'Remote' }),
    item('dev', { group: 'Local' }),
  ])
  assert.deepEqual(
    rows.map((r) => (r.kind === 'group' ? `# ${r.label}` : r.item.label)),
    ['new', '# Local', 'main', 'dev', '# Remote', 'origin/main'],
  )
})

test('the highlight skips headers and disabled items and wraps around', () => {
  const rows = toRows([
    item('a', { group: 'G' }),
    item('b', { group: 'G', disabled: true }),
    item('c', { group: 'G' }),
  ])
  // rows: # G, a, b, c
  assert.equal(stepPickable(rows, 1, 1), 3)
  assert.equal(stepPickable(rows, 3, 1), 1)
  assert.equal(stepPickable(rows, 1, -1), 3)
  assert.equal(stepPickable(rows, null, 1), 1)
  assert.equal(stepPickable(toRows([item('x', { disabled: true })]), null, 1), null)
})

test('the highlight starts on the current item, or on the first match below the actions', () => {
  const items = [
    item('Create new branch…', { alwaysShow: true }),
    item('main', { group: 'Local' }),
    item('origin/main', { group: 'Remote', current: true }),
  ]
  const all = toRows(items)
  assert.equal(firstHighlight(all, ''), 4)
  const typed = toRows(filterItems(items, 'main'))
  assert.equal(firstHighlight(typed, 'main'), 2)
  const actionsOnly = toRows(filterItems(items, 'zzz'))
  assert.equal(firstHighlight(actionsOnly, 'zzz'), 0)
  assert.equal(firstHighlight(toRows([item('x', { disabled: true })]), ''), null)
})
