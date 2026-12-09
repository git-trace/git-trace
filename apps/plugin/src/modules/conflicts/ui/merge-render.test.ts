// Merge editor rendering helpers: segment heights, Result numbering, typed Result text and markup.
import { assert, test } from 'orca/testing'
import { mergeTexts, skipSide, typeOver, useSide } from './merge-model.ts'
import {
  gutterCellHtml,
  readResultCell,
  regionClass,
  regionLines,
  resultCellText,
  resultNumbers,
  sideColumnHtml,
} from './merge-render.ts'

const sample = () => mergeTexts('top\nmid\nend\n', 'top\nm1\nm2\nend\n', 'top\nmT\nend\n')

test('a segment is as tall as its tallest side or the Result', () => {
  const m = sample()
  assert.deepEqual(
    m.segments.map((_, i) => regionLines(m, i)),
    [1, 2, 1],
  )
})

test('Result numbers follow the lines each segment holds', () => {
  const m = sample()
  useSide(m, 1, 'ours')
  useSide(m, 1, 'theirs')
  assert.deepEqual(resultNumbers(m), ['1', '2\n3\n4', '5'])
  assert.equal(resultCellText(m, 1), 'm1\nm2\nmT\n')
})

test('typed Result text takes the file line ending and drops the sentinel newline', () => {
  const m = mergeTexts('a\r\nb', 'a\r\nB', 'a\r\nC')
  assert.deepEqual(readResultCell(m, 0, 'x\ny\n', '\r\n'), ['x\r\n', 'y\r\n'])
  assert.deepEqual(readResultCell(m, 0, '', '\r\n'), [])
  // The last line of the file has no newline; typing there keeps it that way.
  assert.deepEqual(readResultCell(m, m.segments.length - 1, 'z\n', '\r\n'), ['z'])
})

test('segment classes tell kind and whether it is settled', () => {
  const m = sample()
  assert.equal(regionClass(m, 0), 'is-eq')
  assert.equal(regionClass(m, 1), 'is-chunk k-conflict')
  useSide(m, 1, 'ours')
  skipSide(m, 1, 'theirs')
  assert.equal(regionClass(m, 1), 'is-chunk k-conflict is-resolved')
})

test('gutter buttons appear only for a side still waiting', () => {
  const m = sample()
  assert.ok(gutterCellHtml(m, 1, 'ours').includes('data-take="ours"'))
  assert.ok(gutterCellHtml(m, 1, 'theirs').includes('data-ign="theirs"'))
  assert.ok(!gutterCellHtml(m, 0, 'ours').includes('button'))
  useSide(m, 1, 'ours')
  assert.ok(!gutterCellHtml(m, 1, 'ours').includes('button'))
  typeOver(m, 1, ['own\n'])
  assert.ok(!gutterCellHtml(m, 1, 'theirs').includes('button'))
})

test('side columns escape the text and number lines from one', () => {
  const m = mergeTexts('<b>\n', '<b>\n&x\n', '<b>\n')
  const html = sideColumnHtml(m, 'ours')
  assert.ok(html.includes('&lt;b&gt;'))
  assert.ok(html.includes('&amp;x'))
  assert.ok(html.includes('>1</pre>'))
  assert.ok(html.includes('>2</pre>'))
})
