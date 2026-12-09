// Status parser over recorded git output.
import { assert, test } from 'orca/testing'
import { parseStatus } from './status.parse.ts'

test('reads porcelain v2 status with spaces, renames and conflicts', () => {
  const out = [
    '# branch.oid 1234',
    '# branch.head main',
    '# branch.upstream origin/main',
    '# branch.ab +1 -2',
    '1 .M N... 100644 100644 100644 a b my file.ts',
    '2 R. N... 100644 100644 100644 a b R100 new.ts',
    'old.ts',
    'u UU N... 100644 100644 100644 100644 a b c both.ts',
    '? notes.md',
    '',
  ].join('\0')
  const st = parseStatus(out)
  assert.equal(st.ahead, 1)
  assert.equal(st.behind, 2)
  assert.deepEqual(
    st.files.map((f) => [f.path, f.kind, f.oldPath ?? '']),
    [
      ['my file.ts', 'changed', ''],
      ['new.ts', 'changed', 'old.ts'],
      ['both.ts', 'conflict', ''],
      ['notes.md', 'untracked', ''],
    ],
  )
})
