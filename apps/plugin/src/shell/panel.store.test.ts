// The change sections and remote-name splitting that views derive from the panel state.
import { assert, test } from 'orca/testing'
import type { StatusFile } from '#src/modules/changes/changes.types.ts'
import { changeGroups, splitRemote, state } from './panel.store.ts'

const file = (over: Partial<StatusFile> & { path: string }): StatusFile => ({
  index: '.',
  worktree: '.',
  kind: 'changed',
  ...over,
})

const setStatus = (files: StatusFile[]): void => {
  state.status = {
    branch: 'main',
    oid: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    files,
    inProgress: null,
  }
}

test('files fall into conflicts, staged, unstaged and untracked sections', () => {
  setStatus([
    file({ path: 'both.txt', kind: 'conflict', index: 'U', worktree: 'U' }),
    file({ path: 'staged.txt', index: 'A' }),
    file({ path: 'edited.txt', worktree: 'M' }),
    file({ path: 'mixed.txt', index: 'M', worktree: 'M' }),
    file({ path: 'new.txt', kind: 'untracked', index: '?', worktree: '?' }),
  ])
  const groups = changeGroups()
  assert.deepEqual(Object.keys(groups), ['conflicts', 'staged', 'unstaged', 'untracked'])
  assert.deepEqual(
    groups.conflicts.map((r) => [r.path, r.status]),
    [['both.txt', 'U']],
  )
  assert.deepEqual(
    groups.staged.map((r) => [r.path, r.status]),
    [
      ['staged.txt', 'A'],
      ['mixed.txt', 'M'],
    ],
  )
  assert.deepEqual(
    groups.unstaged.map((r) => [r.path, r.status]),
    [
      ['edited.txt', 'M'],
      ['mixed.txt', 'M'],
    ],
  )
  assert.deepEqual(
    groups.untracked.map((r) => [r.path, r.status, r.group]),
    [['new.txt', '?', 'untracked']],
  )
})

test('without a status every section is empty', () => {
  state.status = null
  const groups = changeGroups()
  assert.deepEqual(
    Object.values(groups).map((rows) => rows.length),
    [0, 0, 0, 0],
  )
})

test('the longest remote name wins when splitting a remote branch', () => {
  state.branches = { remotesList: ['corp', 'corp/mirror'] } as unknown as typeof state.branches
  assert.deepEqual(splitRemote('corp/mirror/release/2'), {
    remote: 'corp/mirror',
    branch: 'release/2',
  })
  assert.deepEqual(splitRemote('corp/main'), { remote: 'corp', branch: 'main' })
})

test('an unknown remote splits at the first slash; no slash means no branch part', () => {
  state.branches = { remotesList: [] } as unknown as typeof state.branches
  assert.deepEqual(splitRemote('origin/dev/x'), { remote: 'origin', branch: 'dev/x' })
  assert.deepEqual(splitRemote('lonely'), { remote: 'lonely', branch: 'lonely' })
  assert.deepEqual(splitRemote('/odd'), { remote: '/odd', branch: '/odd' })
  Object.assign(state, { branches: null })
  assert.deepEqual(splitRemote('a/b'), { remote: 'a', branch: 'b' })
})
