// Blame and history HTML: commit runs, ages and renamed paths.
import { assert, test } from 'orca/testing'
import type { Blame, FileCommit } from '#src/modules/blame/blame.types.ts'
import { blameHtml, commitAges, historyHtml } from './blame-render.ts'

const commit = (hash: string, time: number) => ({
  hash,
  author: 'Ann <b>',
  email: '',
  time,
  summary: 'sum',
  path: 'f.ts',
  previous: null,
})
const blame: Blame = {
  path: 'f.ts',
  rev: null,
  commits: [commit('a'.repeat(40), 1000), commit('b'.repeat(40), 3000), commit('0'.repeat(40), 0)],
  lines: [
    { c: 0, line: 1, text: 'x <y>' },
    { c: 0, line: 2, text: 'z' },
    { c: 1, line: 3, text: 'w' },
    { c: 2, line: 4, text: 'new' },
  ],
}

test('ages run from the oldest commit to the newest; uncommitted counts as newest', () => {
  assert.deepEqual(commitAges(blame), [0, 1, 1])
})

test('the gutter names a commit once per run of its lines and escapes text', () => {
  const html = blameHtml(blame, 4000)
  assert.equal(html.match(/is-first/g)?.length, 3)
  assert.equal(html.match(/aaaaaaa/g)?.length, 1)
  assert.ok(html.includes('Ann &lt;b&gt;'))
  assert.ok(html.includes('x &lt;y&gt;'))
  assert.ok(html.includes('Not committed yet'))
})

test('history rows call out renames and older names', () => {
  const base = { parents: [], author: 'A', email: '', time: 0, refs: [], subject: 's' }
  const rows: FileCommit[] = [
    { ...base, hash: '1'.repeat(40), status: 'R', path: 'f.ts', oldPath: 'g.ts' },
    { ...base, hash: '2'.repeat(40), status: 'A', path: 'g.ts' },
  ]
  const html = historyHtml(rows, 0, 'f.ts')
  assert.ok(html.includes('renamed from g.ts'))
  assert.ok(html.includes('as g.ts'))
  assert.ok(html.includes('data-i="1"'))
})
