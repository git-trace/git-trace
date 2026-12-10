// Inline blame text, hover and links, from a recorded blame.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Blame, BlameCommit } from '#src/modules/blame/blame.types.ts'
import {
  commandUri,
  commitAtLine,
  hoverLinks,
  hoverMarkdown,
  inlineText,
  type FileBlame,
} from './inline-blame.utils.ts'

const ZERO = '0'.repeat(40)

const commit = (over: Partial<BlameCommit>): BlameCommit => ({
  hash: 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0',
  author: 'Dev',
  email: 'dev@example.org',
  time: 0,
  summary: 'shout beta',
  path: 'final.md',
  previous: { hash: 'f'.repeat(40), path: 'final.md' },
  ...over,
})

const blame: Blame = {
  path: 'final.md',
  rev: null,
  commits: [commit({}), commit({ hash: ZERO, author: 'Not Committed Yet' })],
  lines: [
    { c: 0, line: 1, text: 'alpha' },
    { c: 1, line: 2, text: 'new' },
  ],
}

const file: FileBlame = { repo: '/repo', path: 'final.md', blame }

test('each editor line maps to the commit that last changed it', () => {
  assert.equal(commitAtLine(blame, 0)?.summary, 'shout beta')
  assert.equal(commitAtLine(blame, 1)?.hash, ZERO)
  assert.equal(commitAtLine(blame, 2), null)
})

test('the inline text names the author, the age and a clipped subject', () => {
  assert.equal(inlineText(commit({}), '3 days ago'), 'Dev, 3 days ago • shout beta')
  const long = inlineText(commit({ summary: 'x'.repeat(80) }), 'just now')
  assert.ok(long.endsWith('x…'))
  assert.equal(long.length, 'Dev, just now • '.length + 60)
  assert.equal(inlineText(commit({ hash: ZERO }), 'just now'), 'You, Uncommitted changes')
})

test('the diff link compares a renamed file with its old name', () => {
  const renamed = commit({ path: 'final.md', previous: { hash: 'f'.repeat(40), path: 'draft.md' } })
  const [diff, blameLink, history] = hoverLinks(file, renamed)
  assert.deepEqual(diff.request, {
    kind: 'diff',
    tag: 'a1b2c3d4',
    stub: {
      v: 1,
      repo: '/repo',
      query: { hash: renamed.hash, path: 'final.md', oldPath: 'draft.md' },
      status: 'R',
      where: 'a1b2c3d4 · shout beta',
    },
  })
  assert.deepEqual(blameLink.request, {
    kind: 'blame',
    stub: { v: 1, repo: '/repo', path: 'final.md', rev: null, mode: 'blame' },
  })
  assert.equal(history.label, 'File History')
  const added = hoverLinks(file, commit({ previous: null }))[0].request
  assert.equal(added.kind === 'diff' && added.stub.status, 'A')
})

test('uncommitted lines have no diff link', () => {
  assert.deepEqual(
    hoverLinks(file, commit({ hash: ZERO })).map((l) => l.label),
    ['Blame File', 'File History'],
  )
})

test('command links survive unbalanced parentheses and decode back to the request', () => {
  const [diff] = hoverLinks(file, commit({ summary: 'fix: odd ) case' }))
  const uri = commandUri('gitTrace.inlineBlame.open', diff.request)
  assert.ok(!/[()]/.test(uri))
  const query = uri.slice(uri.indexOf('?') + 1)
  assert.deepEqual(JSON.parse(decodeURIComponent(query)), [diff.request])
})

test('the hover escapes markdown in names and subjects', () => {
  const text = hoverMarkdown(
    commit({ author: 'a_b*c', summary: 'feat(ui): [x] #1' }),
    'Today 09:12',
    '5 min ago',
    [{ label: 'Open Diff', uri: 'command:x' }],
  )
  assert.ok(text.startsWith('**a\\_b\\*c** \\<dev@example\\.org\\> · 5 min ago'))
  assert.ok(text.includes('feat\\(ui\\): \\[x\\] \\#1'))
  assert.ok(text.endsWith('`a1b2c3d4` · [Open Diff](command:x)'))
  assert.equal(
    hoverMarkdown(commit({ hash: ZERO }), '', '', []),
    '**You** · Uncommitted changes\n\n',
  )
})
