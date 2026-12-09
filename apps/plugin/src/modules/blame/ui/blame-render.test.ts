// Blame and history HTML: commit runs, ages, commit colours, syntax colours and renamed paths.
import { assert, test } from 'orca/testing'
import type { Blame, FileCommit } from '#src/modules/blame/blame.types.ts'
import { LANE_COLORS } from '../../../core/ui/ui.constants.ts'
import { commitAges, commitColor, createBlameRows, historyHtml } from './blame-render.ts'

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
    { c: 0, line: 1, text: 'const x = "<y>"' },
    { c: 0, line: 2, text: '/* z' },
    { c: 1, line: 3, text: 'w */ let' },
    { c: 2, line: 4, text: 'new' },
  ],
}
const allRows = (b: Blame, selected = -1): string[] => {
  const rows = createBlameRows(b, 4000)
  return b.lines.map((_l, i) => rows.html(i, selected))
}

test('ages run from the oldest commit to the newest; uncommitted counts as newest', () => {
  assert.deepEqual(commitAges(blame), [0, 1, 1])
  assert.deepEqual(commitAges({ ...blame, commits: [commit('c'.repeat(40), 5)] }), [1])
})

test('a commit colour comes from the lane palette and is the same for the same hash', () => {
  assert.ok(LANE_COLORS.includes(commitColor('a'.repeat(40))))
  assert.equal(commitColor('1234abcd' + '0'.repeat(32)), commitColor('1234abcd' + 'f'.repeat(32)))
  const hues = new Set(
    Array.from({ length: 64 }, (_v, i) => commitColor(i.toString(16).padStart(8, '0'))),
  )
  assert.ok(hues.size > 4)
})

test('the gutter names a commit once per run of its lines and escapes text', () => {
  const rows = allRows(blame)
  const html = rows.join('')
  assert.equal(html.match(/is-first/g)?.length, 3)
  assert.equal(html.match(/aaaaaaa/g)?.length, 1)
  assert.ok(html.includes('Ann &lt;b&gt;'))
  assert.ok(html.includes('&lt;y&gt;'))
  assert.ok(!html.includes('<y>'))
  assert.ok(html.includes('Not committed yet'))
})

test('every row carries its commit colour and its age for the heat', () => {
  const rows = allRows(blame)
  assert.ok(rows[0].includes(`--a:0.00;--cc:${commitColor('a'.repeat(40))}`))
  assert.ok(rows[1].includes(`--cc:${commitColor('a'.repeat(40))}`))
  assert.ok(rows[2].includes('--a:1.00'))
  // Lines not committed yet have no commit colour: they use the "modified" colour.
  assert.ok(rows[3].includes('is-new'))
  assert.ok(!rows[3].includes('--cc'))
  assert.ok(rows.every((r) => r.includes('c-heat')))
})

test('the picked commit marks all of its rows', () => {
  const rows = allRows(blame, 0)
  assert.deepEqual(
    rows.map((r) => r.includes('is-sel')),
    [true, true, false, false],
  )
})

test('code is coloured by the file type and a comment carries across rows', () => {
  const rows = allRows(blame)
  assert.ok(rows[0].includes('<span class="c-syn_kw">const</span>'))
  assert.ok(rows[0].includes('<span class="c-syn_str">&quot;&lt;y&gt;&quot;</span>'))
  assert.ok(rows[1].includes('<span class="c-syn_com">/* z</span>'))
  assert.ok(rows[2].includes('<span class="c-syn_com">w */</span>'))
  assert.ok(rows[2].includes('<span class="c-syn_kw">let</span>'))
  // A file of unknown type stays plain, still escaped.
  const plain = allRows({ ...blame, path: 'NOTES' })
  assert.ok(!plain.join('').includes('c-syn_'))
  assert.ok(plain[0].includes('&lt;y&gt;'))
})

test('the list is as wide as its longest line, tabs counted as four', () => {
  const rows = createBlameRows({
    ...blame,
    lines: [
      { c: 0, line: 1, text: 'ab' },
      { c: 0, line: 2, text: '\t\tcd' },
    ],
  })
  assert.ok(rows.width.startsWith('calc(10ch + '))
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
