// Where a page of the log ends so that its answer is small enough to be delivered.
import { assert, test } from 'orca/testing'
import type { Commit, Ref } from '#src/core/shared/git.types.ts'
import { measure } from '../../../orca-limits.testkit.ts'
import { fitInAnswer } from './page-fit.ts'

const commits = (count: number, more: Partial<Commit> = {}): Commit[] =>
  Array.from({ length: count }, () => ({
    hash: 'a'.repeat(40),
    parents: ['b'.repeat(40)],
    author: 'Dev',
    email: 'dev@example.test',
    time: 1_700_000_000_000,
    refs: [],
    subject: 'a change',
    ...more,
  }))

const answerSize = (list: Commit[]) => measure({ commits: list, hasMore: true })

test('a page that fits is left as it is', () => {
  const page = commits(500)
  assert.ok(fitInAnswer(page) === page)
  assert.deepEqual(fitInAnswer([]), [])
})

test('a page is cut before 10,000 objects, counting the refs', () => {
  const refs: Ref[] = [
    { type: 'tag', name: 'v1' },
    { type: 'tag', name: 'v2' },
  ]
  for (const page of [commits(5_000), commits(5_000, { refs })]) {
    const { objects } = answerSize(fitInAnswer(page))
    assert.ok(objects > 8_900 && objects < 10_000, String(objects))
  }
})

test('a page is cut before 1 MiB, counting bytes and not characters', () => {
  const { bytes } = answerSize(fitInAnswer(commits(3_000, { subject: 'ộ'.repeat(700) })))
  assert.ok(bytes > 850 * 1024 && bytes < 1024 * 1024, String(bytes))
})

test('a single commit larger than an answer still moves the log on', () => {
  assert.equal(fitInAnswer(commits(3, { subject: 'x'.repeat(2_000_000) })).length, 1)
})
