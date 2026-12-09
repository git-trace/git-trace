// Status refresh decisions: stale panel detection and the kept-stash flags.
import { assert, test } from 'orca/testing'
import type { Branches } from '#src/modules/branches/branches.types.ts'
import type { RepoStatus } from '#src/modules/changes/changes.types.ts'
import { nextStashFlags, panelBehindRepo } from './changes.logic.ts'

const branches = (head: { sha: string; branch: string | null }, ahead = 0, behind = 0): Branches =>
  ({
    head,
    locals: [
      { name: 'other', current: false, ahead: 9, behind: 9 },
      { name: head.branch ?? '', current: true, ahead, behind },
    ],
  }) as unknown as Branches // only the fields panelBehindRepo reads

const status = (over: Partial<RepoStatus> = {}): RepoStatus => ({
  branch: 'dev',
  oid: 'c0ffee',
  upstream: 'origin/dev',
  ahead: 0,
  behind: 0,
  files: [],
  inProgress: null,
  ...over,
})

test('panelBehindRepo is false without branches or without a commit', () => {
  assert.equal(panelBehindRepo(null, status()), false)
  assert.equal(panelBehindRepo(branches({ sha: 'x', branch: 'dev' }), status({ oid: null })), false)
})

test('panelBehindRepo notices a new commit or another branch', () => {
  assert.equal(panelBehindRepo(branches({ sha: 'old', branch: 'dev' }), status()), true)
  assert.equal(panelBehindRepo(branches({ sha: 'c0ffee', branch: 'main' }), status()), true)
  assert.equal(panelBehindRepo(branches({ sha: 'c0ffee', branch: 'dev' }), status()), false)
})

test('panelBehindRepo compares ahead and behind only with an upstream', () => {
  const list = branches({ sha: 'c0ffee', branch: 'dev' }, 1, 0)
  assert.equal(panelBehindRepo(list, status({ ahead: 2 })), true)
  assert.equal(panelBehindRepo(list, status({ ahead: 1 })), false)
  assert.equal(panelBehindRepo(list, status({ ahead: 5, upstream: null })), false)
})

test('nextStashFlags flags a stash restore that stopped on conflicts', () => {
  const idle = { stashConflict: false, stashKept: false }
  const stopped = { conflicts: 2, inProgress: null, lastOp: 'stashPop' }
  assert.deepEqual(nextStashFlags(idle, stopped), { stashConflict: true, stashKept: false })
  assert.deepEqual(nextStashFlags(idle, { ...stopped, lastOp: 'fetch' }), idle)
  assert.deepEqual(nextStashFlags(idle, { ...stopped, inProgress: 'merge' }), idle)
})

test('nextStashFlags offers the kept stash once the conflicts are resolved', () => {
  const flagged = { stashConflict: true, stashKept: false }
  const resolved = { conflicts: 0, inProgress: null, lastOp: 'pull' }
  assert.deepEqual(nextStashFlags(flagged, resolved), { stashConflict: false, stashKept: true })
  // Applying keeps the stash on purpose, and an operation in progress is not finished yet.
  assert.equal(nextStashFlags(flagged, { ...resolved, lastOp: 'stashApply' }).stashKept, false)
  assert.equal(nextStashFlags(flagged, { ...resolved, inProgress: 'rebase' }).stashKept, false)
  assert.deepEqual(nextStashFlags(flagged, { ...resolved, conflicts: 1 }), flagged)
})
