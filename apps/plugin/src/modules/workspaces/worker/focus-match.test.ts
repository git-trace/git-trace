// Matching Orca's focus report to workspaces.
import { assert, test } from 'orca/testing'
import { focusCandidates, matchFocused, type HostWorkspace } from './focus-match.ts'

const ws = (
  id: string,
  name: string,
  branch: string | null,
  path = `/code/${id}`,
): HostWorkspace => ({
  id,
  kind: 'worktree',
  name,
  path,
  branch,
  hostId: null,
})

const list = [
  ws('local::/code/app', 'app', 'refs/heads/main', '/code/app'),
  ws('local::/code/app-wt', 'main', 'refs/heads/main', '/code/app-wt'),
  ws('local::/code/lib', 'lib', 'main', '/code/lib'),
  ws('local::/code/feat', 'feat', 'refs/heads/feature/x', '/code/feat'),
]

test('no report means no candidates', () => {
  assert.deepEqual(focusCandidates(list, null), [])
})

test('an id matches exactly, or by the path after the host prefix', () => {
  assert.deepEqual(
    focusCandidates(list, { workspaceId: 'local::/code/lib', branch: 'x', displayName: 'x' }),
    ['local::/code/lib'],
  )
  assert.deepEqual(
    focusCandidates(list, { workspaceId: 'other::/code/feat', branch: '', displayName: '' }),
    ['local::/code/feat'],
  )
})

test('name and branch together beat the name alone, which beats the branch alone', () => {
  const both = focusCandidates(list, { branch: 'refs/heads/main', displayName: 'app' })
  assert.deepEqual(both, ['local::/code/app'])
  const nameOnly = focusCandidates(list, { branch: 'zzz', displayName: 'lib' })
  assert.deepEqual(nameOnly, ['local::/code/lib'])
  const branchOnly = focusCandidates(list, { branch: 'main', displayName: 'nobody' })
  assert.deepEqual(branchOnly, ['local::/code/app', 'local::/code/app-wt', 'local::/code/lib'])
  assert.deepEqual(focusCandidates(list, { branch: '', displayName: 'nobody' }), [])
})

test('a tie is settled only by the preferred workspace', () => {
  const tie = { branch: 'main', displayName: 'nobody' }
  assert.equal(matchFocused(list, tie), null)
  assert.equal(matchFocused(list, tie, 'local::/code/lib'), 'local::/code/lib')
  assert.equal(matchFocused(list, tie, 'local::/code/feat'), null)
  assert.equal(matchFocused(list, { branch: 'feature/x', displayName: 'q' }), 'local::/code/feat')
})
