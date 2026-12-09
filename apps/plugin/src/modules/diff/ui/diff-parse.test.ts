// Unified diff parsing: line numbers, header-looking lines inside hunks, binary notices, changed spans.
import { assert, test } from 'orca/testing'
import { binarySummary, diffStats, parseDiff } from './diff-parse.ts'

const SAMPLE = [
  'diff --git a/src/app.js b/src/app.js',
  'index 9f3..a41 100644',
  '--- a/src/app.js',
  '+++ b/src/app.js',
  '@@ -10,4 +10,4 @@ function run',
  ' stay',
  '-let retries = 3',
  '+let retries = 5',
  '-- dashes',
  '++ pluses',
  '\\ No newline at end of file',
  '',
].join('\n')

test('numbers each line and treats header-looking lines inside a hunk as content', () => {
  const { rows } = parseDiff(SAMPLE)
  assert.deepEqual(
    rows.map((r) => [r.kind, r.old, r.new]),
    [
      ['hunk', undefined, undefined],
      ['ctx', 10, 10],
      ['del', 11, undefined],
      ['add', undefined, 11],
      ['del', 12, undefined],
      ['add', undefined, 12],
      ['note', undefined, undefined],
    ],
  )
  assert.deepEqual(diffStats(rows), { add: 2, del: 2 })
})

test('marks only the part of a replaced line that changed', () => {
  const { rows } = parseDiff(SAMPLE)
  const spanOf = (row: (typeof rows)[number]): string => {
    const [from, to] = row.mark as [number, number]
    return row.text.slice(from, to)
  }
  assert.equal(spanOf(rows[2]), '3')
  assert.equal(spanOf(rows[3]), '5')
  assert.equal(rows[4].mark, undefined)
})

test('leaves lines that share almost nothing unmarked', () => {
  const { rows } = parseDiff('@@ -1 +1 @@\n-alpha\n+zeta\n')
  assert.equal(rows[1].mark, undefined)
  assert.equal(rows[2].mark, undefined)
})

test('a file row per diff only when asked, plus notices for empty and cut input', () => {
  const two = [SAMPLE, 'diff --git a/z.txt b/dir/z.txt', '@@ -1 +1 @@', '-a', '+b'].join('\n')
  const names = parseDiff(two, { files: true })
    .rows.filter((r) => r.kind === 'file')
    .map((r) => r.text)
  assert.deepEqual(names, ['src/app.js', 'dir/z.txt'])
  assert.equal(
    parseDiff(two).rows.some((r) => r.kind === 'file'),
    false,
  )
  assert.equal(parseDiff('  \n').rows[0].kind, 'info')
  assert.equal(parseDiff(SAMPLE, { truncated: true }).rows.at(-1)?.kind, 'info')
})

test('skips extended headers such as renames and modes', () => {
  const renamed = [
    'diff --git a/a.txt b/b.txt',
    'similarity index 90%',
    'rename from a.txt',
    'rename to b.txt',
    '@@ -1 +1 @@',
    '-one',
    '+two',
  ].join('\n')
  assert.deepEqual(
    parseDiff(renamed).rows.map((r) => r.kind),
    ['hunk', 'del', 'add'],
  )
})

test('summarizes binary changes, with and without sizes', () => {
  assert.equal(
    binarySummary('Binary files a/pic.gif and b/pic.gif differ', { oldSize: 3072, newSize: 1024 }),
    'Binary GIF file changed · 3.0 KB → 1.0 KB (−2.0 KB)',
  )
  assert.equal(
    binarySummary('Binary files a/pic.gif and b/pic.gif differ', { oldSize: 700, newSize: 700 }),
    'Binary GIF file changed · 700 B → 700 B, same size',
  )
  assert.equal(
    binarySummary('Binary files /dev/null and b/blob differ', { oldSize: 0, newSize: 2048 }),
    'Binary file added · 2.0 KB',
  )
  assert.equal(
    binarySummary('Binary files a/x.dat and /dev/null differ', null),
    'Binary DAT file deleted',
  )
  assert.equal(
    binarySummary('Binary files "a/my file.png" and "b/my file.png" differ', null),
    'Binary PNG file changed',
  )
})
