// Choosing the shown repository from Orca's focus report and the workspace list.
import { assert, test } from 'orca/testing'
import type { RepoContext, WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { nextRepoPath, resolveFocus } from './workspace-follow.utils.ts'

const entry = (id: string, git = true): WorkspaceEntry => ({
  id,
  kind: 'worktree',
  name: id,
  path: `/work/${id}`,
  branch: null,
  git,
  project: git ? 'proj' : null,
  root: null,
  main: false,
})

const report = (patch: Partial<RepoContext>): RepoContext => ({
  workspaces: [],
  focused: null,
  candidates: [],
  hasContext: true,
  ...patch,
})

const none = { lastPickedId: null, shownId: undefined, focusedId: undefined }

test('no context from Orca means no focus opinion at all', () => {
  assert.equal(
    resolveFocus(report({ hasContext: false, focused: 'a', candidates: ['a'] }), none),
    undefined,
  )
})

test('a lone candidate wins, an empty report gives null', () => {
  assert.equal(resolveFocus(report({ candidates: ['solo'] }), none), 'solo')
  assert.equal(resolveFocus(report({ focused: 'only' }), none), 'only')
  assert.equal(resolveFocus(report({}), none), null)
})

test('ties go to the last pick, then the shown repository, then the last focus', () => {
  const tie = report({ candidates: ['x', 'y', 'z'] })
  assert.equal(resolveFocus(tie, { lastPickedId: 'y', shownId: 'z', focusedId: 'x' }), 'y')
  assert.equal(resolveFocus(tie, { lastPickedId: 'q', shownId: 'z', focusedId: 'x' }), 'z')
  assert.equal(resolveFocus(tie, { lastPickedId: null, shownId: undefined, focusedId: 'x' }), 'x')
  assert.equal(resolveFocus(tie, none), null)
})

test('following the focus moves to the focused workspace', () => {
  const workspaces = [entry('a'), entry('b')]
  const base = { workspaces, current: '/work/a', focused: workspaces[1], lastPickedId: null }
  assert.equal(nextRepoPath({ ...base, followFocus: true }), '/work/b')
  assert.equal(nextRepoPath({ ...base, followFocus: false }), '/work/a')
})

test('with nothing shown it falls back: focus, last pick, then the first Git workspace', () => {
  const workspaces = [entry('plain', false), entry('g1'), entry('g2')]
  const none2 = { workspaces, current: null, followFocus: false }
  assert.equal(nextRepoPath({ ...none2, focused: workspaces[2], lastPickedId: 'g1' }), '/work/g2')
  assert.equal(nextRepoPath({ ...none2, focused: undefined, lastPickedId: 'g2' }), '/work/g2')
  assert.equal(nextRepoPath({ ...none2, focused: undefined, lastPickedId: null }), '/work/g1')
  assert.equal(
    nextRepoPath({
      ...none2,
      workspaces: [entry('plain', false)],
      focused: undefined,
      lastPickedId: null,
    }),
    null,
  )
})

test('a shown repository that left Orca is replaced', () => {
  const workspaces = [entry('g1')]
  const gone = { workspaces, current: '/work/removed', followFocus: false, lastPickedId: null }
  assert.equal(nextRepoPath({ ...gone, focused: undefined }), '/work/g1')
  assert.equal(nextRepoPath({ ...gone, focused: entry('g9') }), '/work/g9')
})
