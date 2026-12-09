// Colours of the merge columns: they follow the language of the file and the lines of each segment.
import { assert, test } from 'orca/testing'
import { columnColors, mergeLanguage } from './merge-colors.ts'
import { mergeTexts, typeOver, useSide } from './merge-model.ts'
import { resultCellHtml, sideCellHtml, sideColumnHtml } from './merge-render.ts'

const BASE = 'const n = 1\n/* note\nstill note */\nlet z = 2\n'
const OURS = 'const n = 10\n/* note\nstill note */\nlet z = 2\n'
const THEIRS = 'const n = 1\n/* note\nstill note */\nlet z = "two"\n'
const sample = () => mergeTexts(BASE, OURS, THEIRS)

test('keyword and number spans appear in a coloured side column', () => {
  const m = sample()
  const html = sideColumnHtml(m, 'ours', columnColors(m, 'ours', mergeLanguage('src/a.ts')))
  assert.ok(html.includes('<span class="c-syn_kw">const</span>'))
  assert.ok(html.includes('<span class="c-syn_num">10</span>'))
})

test('a block comment keeps its colour across the lines of a segment and the next ones', () => {
  const m = sample()
  const colors = columnColors(m, 'theirs', mergeLanguage('a.ts'))
  const rows = m.segments.flatMap((_, i) => colors(i))
  assert.equal(rows.length, 4)
  assert.ok(rows[1].includes('c-syn_com'))
  assert.ok(rows[2].includes('c-syn_com'))
  assert.ok(rows[3].includes('c-syn_str'))
})

test('the Result is coloured from the decisions made so far, text escaped', () => {
  const m = mergeTexts('x\n', '<a>\n', '<b>\n')
  const lang = mergeLanguage('page.html')
  useSide(m, 0, 'ours')
  const html = resultCellHtml(m, 0, columnColors(m, 'result', lang)(0))
  assert.ok(html.includes('contenteditable="plaintext-only"'))
  assert.ok(!html.includes('<a>'))
  assert.ok(html.includes('&lt;'))
  typeOver(m, 0, ['typed()\n'])
  const after = columnColors(m, 'result', mergeLanguage('a.ts'))(0)
  assert.equal(after.length, 1)
  assert.ok(after[0].includes('typed'))
})

test('plain languages and missing colours fall back to escaped text', () => {
  const m = mergeTexts('a\n', '<&>\n', 'a\n')
  assert.ok(sideCellHtml(m, 0, 'ours').includes('&lt;&amp;&gt;'))
  const plain = columnColors(m, 'ours', mergeLanguage('notes.txt'))(0)
  assert.deepEqual(plain, ['&lt;&amp;&gt;'])
})

test('a filled Result cell ends in the sentinel newline', () => {
  const m = mergeTexts('one\ntwo\n', 'one\n2\n', 'uno\ntwo\n')
  const colors = columnColors(m, 'result', mergeLanguage('a.ts'))
  assert.ok(resultCellHtml(m, 0, colors(0)).includes('\n</div>'))
})
