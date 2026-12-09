// Unified diff parsing: numbering, headers inside hunks, binary summaries and changed spans.
import { assert, test } from 'orca/testing'
import { binarySummary, diffStats, parseDiff } from './diff-parse.ts'

const DIFF = [
  'diff --git a/x.ts b/x.ts',
  'index 1..2 100644',
  '--- a/x.ts',
  '+++ b/x.ts',
  '@@ -3,3 +3,3 @@ fn',
  ' keep',
  '-const value = 1',
  '+const value = 2',
  '--- not a header',
  '+++ added',
  '\\ No newline at end of file',
  '',
].join('\n')

test('numbers lines and keeps hunk lines that look like headers', () => {
  const { rows } = parseDiff(DIFF)
  assert.deepEqual(
    rows.map((r) => [r.kind, r.old ?? null, r.new ?? null]),
    [
      ['hunk', null, null],
      ['ctx', 3, 3],
      ['del', 4, null],
      ['add', null, 4],
      ['del', 5, null],
      ['add', null, 5],
      ['note', null, null],
    ],
  )
  assert.deepEqual(diffStats(rows), { add: 2, del: 2 })
})

test('marks the changed span of a replaced line', () => {
  const { rows } = parseDiff(DIFF)
  const del = rows[2]
  assert.equal(del.text.slice(...(del.mark as [number, number])), '1')
  assert.equal(rows[3].text.slice(...(rows[3].mark as [number, number])), '2')
})

test('file rows for multi-file diffs, and empty or truncated input', () => {
  assert.equal(parseDiff(DIFF, { files: true }).rows[0].text, 'x.ts')
  assert.equal(parseDiff('').rows[0].kind, 'info')
  assert.equal(parseDiff(DIFF, { truncated: true }).rows.at(-1)?.kind, 'info')
})

test('summarizes binary changes with sizes', () => {
  assert.equal(
    binarySummary('Binary files a/i.png and b/i.png differ', { oldSize: 2048, newSize: 1024 }),
    'Binary PNG file changed · 2.0 KB → 1.0 KB (−1.0 KB)',
  )
  assert.equal(
    binarySummary('Binary files /dev/null and b/f.bin differ', null),
    'Binary BIN file added',
  )
})
