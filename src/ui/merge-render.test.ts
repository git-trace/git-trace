// Merge editor rendering helpers: region heights, Result numbering and reading typed Result text.
import { assert, test } from 'orca/testing'
import { buildRegions, createMerge, take } from './merge-model.ts'
import { readResultCell, regionLines, resultCellText, resultNumbers } from './merge-render.ts'

const merge = () => createMerge(buildRegions('a\nb\nc\n', 'a\nB1\nB2\nc\n', 'a\nX\nc\n'))

test('a region is as tall as its longest side or Result', () => {
  const m = merge()
  assert.deepEqual(
    m.regions.map((_, i) => regionLines(m, i)),
    [1, 2, 1],
  )
})

test('Result numbers follow the lines each region holds', () => {
  const m = merge()
  take(m, 1, 'ours')
  take(m, 1, 'theirs')
  assert.deepEqual(resultNumbers(m), ['1', '2\n3\n4', '5'])
  assert.equal(resultCellText(m, 1), 'B1\nB2\nX\n')
})

test('typed Result text keeps line endings and drops the sentinel newline', () => {
  const m = createMerge(buildRegions('a\r\nb', 'a\r\nB', 'a\r\nC'))
  assert.deepEqual(readResultCell(m, 0, 'x\ny\n', '\r\n'), ['x\r\n', 'y\r\n'])
  // The file's last line has no newline: typing there keeps it that way.
  assert.deepEqual(readResultCell(m, m.regions.length - 1, 'z\n', '\r\n'), ['z'])
})
