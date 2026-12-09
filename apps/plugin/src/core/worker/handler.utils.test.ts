// Request helpers: the repository of a request, error shaping and output trimming.
import { assert, test } from 'orca/testing'
import { GitError } from './git-runner.ts'
import { lastLines, repoOf, safe } from './handler.utils.ts'

test('repoOf returns the repository path and refuses a missing or non-string one', () => {
  assert.equal(repoOf({ repo: '/r/app' }), '/r/app')
  for (const bad of [undefined, null, {}, { repo: '' }, { repo: 4 }, 'x']) {
    assert.throws(() => repoOf(bad), /No repository selected/)
  }
})

test('safe passes the input and the id of the calling panel to the handler', async () => {
  const handler = safe(async (input: { n: number }, panelId) => ({ n: input.n + 1, panelId }))
  assert.deepEqual(await handler({ n: 1 }, { panel: { id: 'p7' } }), { n: 2, panelId: 'p7' })
  assert.deepEqual(await handler({ n: 1 }), { n: 2, panelId: null })
})

test('safe hands the handler an empty object when the request has no input', async () => {
  const handler = safe((input: { a?: number }) => Object.keys(input).length)
  assert.equal(await handler(undefined as unknown as { a?: number }), 0)
})

test('safe rethrows failures as plain errors with the original code, or action_failed', async () => {
  const fromGit = safe(() => {
    throw new GitError('no such ref', { code: 'ref_missing' })
  })
  await assert.rejects(fromGit({}), (error: unknown) => {
    const err = error as Error & { code?: string }
    assert.equal(err.message, 'no such ref')
    assert.equal(err.code, 'ref_missing')
    assert.equal(err instanceof GitError, false)
    return true
  })
  const fromString = safe(() => {
    throw 'just text'
  })
  await assert.rejects(fromString({}), (error: unknown) => {
    const err = error as Error & { code?: string }
    assert.equal(err.message, 'just text')
    assert.equal(err.code, 'action_failed')
    return true
  })
})

test('lastLines keeps the tail of the output without surrounding blank space', () => {
  assert.equal(lastLines('\n a\nb\nc\nd \n\n', 2), 'c\nd')
  assert.equal(lastLines('only', 3), 'only')
  assert.equal(lastLines('', 3), '')
})
