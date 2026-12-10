// Git Trace tab addresses: the stub's name and file, and only stubs Git Trace writes come back.
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { stubFileOf, stubUriParts } from './stub-uri.utils.ts'

const EXTS = ['.gittrace', '.gitdiff', '.gitblame']
const repo = path.resolve('/work/repo')
const inGit = path.join(repo, '.git', 'git-trace', 'worker.ts (db27e329).gitdiff')

test('the URI shows the tab name and carries the stub file', () => {
  assert.deepEqual(stubUriParts(inGit), {
    path: '/worker.ts (db27e329).gitdiff',
    query: inGit,
  })
})

test('stubs in .git/git-trace and in a linked worktree .git-trace come back', () => {
  assert.equal(stubFileOf(inGit, EXTS), inGit)
  const linked = path.join(repo, '.git-trace', 'a.ts (blame).gitblame')
  assert.equal(stubFileOf(linked, EXTS), linked)
})

test('anything Git Trace does not write is refused', () => {
  const refused = [
    'relative/.git/git-trace/x.gitdiff',
    path.join(repo, '.git', 'git-trace', 'notes.txt'),
    path.join(repo, 'git-trace', 'x.gitdiff'),
    path.join(repo, 'src', 'x.gitdiff'),
    repo + path.sep + ['.git', 'git-trace', '..', '..', 'x.gitdiff'].join(path.sep),
  ]
  for (const query of refused) assert.equal(stubFileOf(query, EXTS), null, query)
})
