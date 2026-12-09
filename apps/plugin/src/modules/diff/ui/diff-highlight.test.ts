// Syntax colours in a diff: language per file header, the sign kept out of the tokens, old and new
// text kept apart, and the changed-span mark laid over the colours.
import { assert, test } from 'orca/testing'
import { createDiffHighlighter } from './diff-highlight.ts'
import { parseDiff } from './diff-parse.ts'

const TWO_FILES = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1..2 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,3 +1,3 @@',
  ' const keep = 1',
  '-const price = 10 // old',
  '+const price = 12 // new',
  ' export {}',
  'diff --git a/tool.py b/tool.py',
  '--- a/tool.py',
  '+++ b/tool.py',
  '@@ -1,2 +1,2 @@',
  ' def run():',
  '-    return None',
  '+    return True',
  '',
].join('\n')

test('rows are coloured in the language of their file and keep the sign out of the tokens', () => {
  const parsed = parseDiff(TWO_FILES)
  const html = createDiffHighlighter(parsed)
  const rowOf = (text: string): number => parsed.rows.findIndex((r) => r.text === text)
  const added = html(rowOf('+const price = 12 // new'))
  assert.ok(added?.startsWith('<span class="c-syn_kw">const</span>'))
  assert.ok(added?.includes('<span class="c-syn_num">12</span>'))
  assert.ok(added?.includes('<span class="c-syn_com">// new</span>'))
  // Python: the second file, where "#" and "def" mean something else than in TypeScript.
  const py = html(rowOf(' def run():'))
  assert.ok(py?.includes('<span class="c-syn_kw">def</span>'))
  assert.ok(py?.includes('<span class="c-syn_fn">run</span>'))
  assert.ok(html(rowOf('+    return True'))?.includes('<span class="c-syn_kw">True</span>'))
  // Hunk headers hold no code.
  assert.equal(html(rowOf('@@ -1,3 +1,3 @@')), null)
})

test('a diff without a file header uses the path it was asked for', () => {
  const bare = parseDiff(['@@ -1 +1 @@', '-let a = 1', '+let a = 2', ''].join('\n'))
  assert.equal(bare.files.length, 0)
  assert.ok(createDiffHighlighter(bare, 'x.ts')(2)?.includes('c-syn_kw'))
  assert.ok(!createDiffHighlighter(bare, 'x.txt')(2)?.includes('c-syn_kw'))
  assert.ok(createDiffHighlighter(bare)(0) === null)
})

test('a comment opened in an added line does not colour the removed line next to it', () => {
  const diff = ['@@ -1,2 +1,2 @@', '-let a = 1', '-let b = 2', '+/* start', '+let c = 3', ''].join(
    '\n',
  )
  const parsed = parseDiff(diff)
  const html = createDiffHighlighter(parsed, 'a.ts')
  assert.ok(html(1)?.includes('c-syn_kw'))
  assert.ok(html(2)?.includes('c-syn_kw'))
  assert.equal(html(3), '<span class="c-syn_com">/* start</span>')
  assert.equal(html(4), '<span class="c-syn_com">let c = 3</span>')
})

test('the changed span is marked over the colours; the mark counts the sign', () => {
  const parsed = parseDiff(TWO_FILES)
  const html = createDiffHighlighter(parsed)
  const at = parsed.rows.findIndex((r) => r.text === '+const price = 12 // new')
  const row = parsed.rows[at]
  assert.ok(row.mark)
  const out = html(at, row.mark) ?? ''
  assert.equal(out.match(/<mark>/g)?.length, 1)
  assert.equal(out.match(/<\/mark>/g)?.length, 1)
  // The marked stretch is exactly the text the diff pairing reported.
  const [from, to] = row.mark ?? [0, 0]
  const plain = out.replace(/<(?!mark|\/mark)[^>]*>/g, '')
  assert.ok(plain.includes('<mark>' + row.text.slice(from, to) + '</mark>'))
})
