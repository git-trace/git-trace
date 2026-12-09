// The blame porcelain reader over recorded output.
import { assert, test } from 'orca/testing'
import { parseBlame } from './blame.parse.ts'

const sha = (digit: string): string => digit.repeat(40)

test('details are read once per commit; later lines of the same commit reuse it', () => {
  const output = [
    `${sha('c')} 4 1 2`,
    'author Rin Okada',
    'author-mail <rin@example.org>',
    'author-time 1650000000',
    'summary tidy up',
    'filename lib/util.ts',
    '\tconst a = 1',
    `${sha('c')} 5 2`,
    '\t  nested()',
    '',
  ].join('\n')
  const { commits, lines } = parseBlame(output)
  assert.equal(commits.length, 1)
  assert.deepEqual(commits[0], {
    hash: sha('c'),
    author: 'Rin Okada',
    email: 'rin@example.org',
    time: 1650000000000,
    summary: 'tidy up',
    path: 'lib/util.ts',
    previous: null,
  })
  assert.deepEqual(lines, [
    { c: 0, line: 4, text: 'const a = 1' },
    { c: 0, line: 5, text: '  nested()' },
  ])
})

test('a previous-name line records where the file came from; unknown keys are skipped', () => {
  const output = [
    `${sha('d')} 1 1 1`,
    'author Sam',
    'boundary',
    'committer-tz +0100',
    `previous ${sha('e')} src/old name.ts`,
    'filename src/new.ts',
    '\tfirst',
  ].join('\n')
  const { commits } = parseBlame(output)
  assert.deepEqual(commits[0].previous, { hash: sha('e'), path: 'src/old name.ts' })
  assert.equal(commits[0].path, 'src/new.ts')
})

test('lines of different commits keep their own commit index, in first-seen order', () => {
  const output = [
    `${sha('1')} 1 1 1`,
    'author One',
    'filename f',
    '\ta',
    `${sha('2')} 1 2 1`,
    'author Two',
    'filename f',
    '\tb',
    `${sha('1')} 3 3 1`,
    '\tc',
  ].join('\n')
  const { commits, lines } = parseBlame(output)
  assert.deepEqual(
    commits.map((c) => c.author),
    ['One', 'Two'],
  )
  assert.deepEqual(
    lines.map((l) => l.c),
    [0, 1, 0],
  )
})
