// The reader of the repository probe output.
import { assert, test } from 'orca/testing'
import { parseProjectProbe } from './project-info.ts'

test('the main checkout is its own project root', () => {
  assert.deepEqual(parseProjectProbe('/srv/shop\n/srv/shop/.git\n'), {
    git: true,
    project: 'shop',
    root: '/srv/shop',
    main: true,
  })
})

test('a linked worktree reports the project of the shared git dir', () => {
  const info = parseProjectProbe('/srv/trees/shop-fix\n/srv/shop/.git\n')
  assert.deepEqual([info.project, info.root, info.main], ['shop', '/srv/shop', false])
})

test('a bare repository loses its .git suffix in the project name', () => {
  const info = parseProjectProbe('/srv/bare/shop.git\n/srv/bare/shop.git/\n')
  assert.deepEqual([info.project, info.root], ['shop', '/srv/bare/shop.git'])
})
