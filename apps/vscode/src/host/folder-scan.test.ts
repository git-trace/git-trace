// Git's answers about a window folder, turned into paths this host can open.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadOnVscode } from '../host-bundle.testkit.ts'
import type * as folderScanFile from './folder-scan.ts'

const { folderScan } = await loadOnVscode<typeof folderScanFile>('host/folder-scan.ts', {})

test('a WSL folder on Windows keeps its share in front of the paths git prints', () => {
  const share = '\\\\wsl.localhost\\Ubuntu'
  const scan = folderScan(
    `${share}\\home\\me\\app\\web`,
    'worktree /home/me/app\nHEAD 1\nbranch refs/heads/main\n\n',
    '/home/me/app\nweb/\n',
    'win32',
  )
  assert.equal(scan.toplevel, `${share}\\home\\me\\app`)
  assert.equal(scan.worktrees?.[0].path, scan.toplevel)
  assert.equal(scan.resolved?.replace(/\\$/, ''), `${share}\\home\\me\\app\\web`)
})

test('a folder outside Git has nothing', () => {
  assert.deepEqual(folderScan('/notes', null, null, 'linux'), {
    folder: '/notes',
    worktrees: null,
    toplevel: null,
    resolved: null,
  })
})

test('the main worktree of a submodule is where its files are, not its data folder', () => {
  const main = 'worktree /app/data/modules/sub\nHEAD 1\nbranch refs/heads/main\n\n'
  const linked = 'worktree /wt/sub-fix\nHEAD 1\nbranch refs/heads/fix\n\n'
  const worktreesOf = (folder: string, data: string) =>
    folderScan(folder, main + linked, `${folder}\n\n${data}\n`, 'linux').worktrees?.map((w) => [
      w.path,
      w.branch,
    ])
  assert.deepEqual(worktreesOf('/app/sub', '../data/modules/sub'), [
    ['/app/sub', 'main'],
    ['/wt/sub-fix', 'fix'],
  ])
  assert.deepEqual(worktreesOf('/wt/sub-fix', '/app/data/modules/sub'), [['/wt/sub-fix', 'fix']])
})
