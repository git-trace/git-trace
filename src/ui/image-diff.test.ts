// Which two versions an image diff compares.
import { assert, test } from 'orca/testing'
import { imageSides } from './image-diff.ts'

const changed = 'Binary files a/i.png and b/i.png differ'

test('a commit compares its parent with itself, under the old name when renamed', () => {
  assert.deepEqual(
    imageSides({ hash: 'c1', parent: 'p1', path: 'n.png', oldPath: 'o.png' }, changed),
    [
      { path: 'o.png', source: { at: 'rev', rev: 'p1' } },
      { path: 'n.png', source: { at: 'rev', rev: 'c1' } },
    ],
  )
})

test('working tree, staged and untracked sides; added and deleted files have one side', () => {
  assert.deepEqual(imageSides({ path: 'i.png' }, changed), [
    { path: 'i.png', source: { at: 'index' } },
    { path: 'i.png', source: { at: 'disk' } },
  ])
  assert.deepEqual(imageSides({ path: 'i.png', staged: true }, changed)[0], {
    path: 'i.png',
    source: { at: 'rev', rev: 'HEAD' },
  })
  assert.deepEqual(imageSides({ path: 'i.png', untracked: true }, changed)[0], null)
  const added = 'Binary files /dev/null and b/i.png differ'
  assert.equal(imageSides({ hash: 'c', parent: 'p', path: 'i.png' }, added)[0], null)
  const deleted = 'Binary files a/i.png and /dev/null differ'
  assert.equal(imageSides({ hash: 'c', parent: 'p', path: 'i.png' }, deleted)[1], null)
})
