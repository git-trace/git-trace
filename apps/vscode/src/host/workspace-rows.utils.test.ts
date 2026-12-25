// VS Code folders as Orca workspace rows, and the row that holds a file.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  resolveInFolders,
  rowOfFile,
  workspaceRows,
  type FolderScan,
} from './workspace-rows.utils.ts'

const tree = (p: string, branch: string | null, extra: object = {}) => ({
  path: p,
  branch,
  bare: false,
  prunable: false,
  ...extra,
})

test('a plain folder stays a folder row', () => {
  assert.deepEqual(
    workspaceRows([{ folder: '/notes', worktrees: null, toplevel: null, resolved: null }]),
    [
      {
        id: 'local::/notes',
        kind: 'folder',
        name: 'notes',
        project: null,
        path: '/notes',
        branch: null,
        hostId: 'local',
      },
    ],
  )
})

test('a folder inside a repository stands for its worktree, listed with the other worktrees', () => {
  const scan: FolderScan = {
    folder: '/src/app/packages/web',
    toplevel: '/src/app',
    resolved: '/src/app/packages/web',
    worktrees: [
      tree('/src/app', 'main'),
      tree('/src/app-fix', 'fix/login'),
      tree('/old', null, { prunable: true }),
    ],
  }
  const rows = workspaceRows([scan, { ...scan, folder: '/src/app/docs' }])
  assert.deepEqual(
    rows.map((r) => [r.id, r.name, r.project, r.branch, r.kind]),
    [
      ['local::/src/app', 'app', 'app', 'main', 'worktree'],
      ['local::/src/app-fix', 'app-fix', 'app', 'fix/login', 'worktree'],
    ],
  )
})

test('a bare main repository names the project and is left out', () => {
  const rows = workspaceRows([
    {
      folder: '/w/feat',
      toplevel: '/w/feat',
      resolved: '/w/feat',
      worktrees: [tree('/w/repo.git', null, { bare: true }), tree('/w/feat', 'feat')],
    },
  ])
  assert.deepEqual(
    rows.map((r) => [r.path, r.project]),
    [['/w/feat', 'repo.git']],
  )
})

test('a file belongs to the deepest row that holds it, with either slash', () => {
  const rows = workspaceRows([
    {
      folder: '/a',
      toplevel: '/a',
      resolved: '/a',
      worktrees: [tree('/a', 'main'), tree('/a/.wt/feat', 'feat')],
    },
  ])
  assert.equal(rowOfFile(rows, '/a/.wt/feat/src/x.ts')?.branch, 'feat')
  assert.equal(rowOfFile(rows, '/a/src/x.ts')?.branch, 'main')
  assert.equal(rowOfFile(rows, '/ab/x.ts'), null)
  const win = workspaceRows([
    { folder: 'C:\\r', toplevel: 'C:\\r', resolved: 'C:\\r', worktrees: [tree('C:\\r', 'main')] },
  ])
  assert.equal(rowOfFile(win, 'C:\\r\\src\\x.ts')?.name, 'r')
})

test('a file is found in the row git names, however the window spells its folder', () => {
  const scans: FolderScan[] = [
    {
      folder: 'c:\\work\\r\\web',
      toplevel: 'C:\\work\\r',
      resolved: 'C:\\work\\r\\web',
      worktrees: [tree('C:\\work\\r', 'main')],
    },
    {
      folder: '/home/me/link/web',
      toplevel: '/data/app',
      resolved: '/data/app/web',
      worktrees: [tree('/data/app', 'main'), tree('/data/app/web/.wt/x', 'x')],
    },
  ]
  const rows = workspaceRows(scans)
  const rowOf = (file: string) => rowOfFile(rows, resolveInFolders(scans, file))?.path
  assert.equal(rowOf('c:\\work\\r\\web\\a.ts'), 'C:\\work\\r')
  assert.equal(rowOf('c:\\work\\r\\README.md'), 'C:\\work\\r', 'outside the opened folder')
  assert.equal(rowOf('/home/me/link/web/src/a.ts'), '/data/app')
  assert.equal(rowOf('/home/me/link/web/.wt/x/a.ts'), '/data/app/web/.wt/x')
  assert.equal(rowOf('/data/app/web/.wt/x/a.ts'), '/data/app/web/.wt/x')
  assert.equal(rowOf('/home/me/link/webs/a.ts'), undefined)
})
