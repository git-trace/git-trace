// The file-history log reader over recorded output.
import { assert, test } from 'orca/testing'
import { FILE_LOG_FORMAT, parseFileLog } from './file-log.parse.ts'

const RS = '\x1e'
const FS = '\x1f'

const record = (
  hash: string,
  parents: string,
  subject: string,
  change: string,
  deco = '',
): string =>
  RS + [hash, parents, 'Ada', 'ada@example.org', '1600000000', deco, subject, change].join(FS)

test('the format starts a record, lists seven fields and ends with a field mark', () => {
  assert.equal(FILE_LOG_FORMAT.startsWith('%x1e'), true)
  assert.equal(FILE_LOG_FORMAT.split('%x1f').length, 8)
  assert.equal(FILE_LOG_FORMAT.endsWith('%x1f'), true)
})

test('a rename hands the old name to the older commits', () => {
  const output =
    record('a'.repeat(40), 'b'.repeat(40), 'edit', '\nM\tdocs/final.md\n', 'HEAD -> main') +
    record('b'.repeat(40), 'c'.repeat(40), 'move', '\nR097\tdocs/draft.md\tdocs/final.md\n') +
    record('c'.repeat(40), '', 'create', '\nA\tdocs/draft.md\n')
  const commits = parseFileLog(output, 'docs/final.md')
  assert.deepEqual(
    commits.map((c) => [c.subject, c.status, c.path, c.oldPath ?? null]),
    [
      ['edit', 'M', 'docs/final.md', null],
      ['move', 'R', 'docs/final.md', 'docs/draft.md'],
      ['create', 'A', 'docs/draft.md', null],
    ],
  )
  assert.deepEqual(commits[2].parents, [])
  assert.deepEqual(commits[0].parents, ['b'.repeat(40)])
  assert.equal(commits[0].time, 1600000000000)
})

test('fragments too short to be a commit hash are ignored', () => {
  assert.deepEqual(parseFileLog('', 'x'), [])
  assert.deepEqual(parseFileLog(RS + 'abc' + FS + 'rest', 'x'), [])
})
