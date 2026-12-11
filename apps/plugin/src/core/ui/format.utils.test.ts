// Text formatting shared by the panel and the editor tabs.
import { assert, test } from 'orca/testing'
import {
  esc,
  formatDate,
  formatSize,
  initials,
  laneColor,
  lastLines,
  nameColor,
  plural,
  relativeTime,
  shortDate,
  shortRev,
  splitPath,
} from './format.utils.ts'
import { LANE_COLORS } from './ui.constants.ts'

test('esc escapes HTML, quotes included, and tolerates missing values', () => {
  assert.equal(
    esc('<a href="x" title=\'y\'>&</a>'),
    '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
  )
  assert.equal(esc(undefined), '')
  assert.equal(esc(null), '')
  assert.equal(esc(42), '42')
})

test('plural adds an s except for exactly one', () => {
  assert.equal(plural(0, 'file'), '0 files')
  assert.equal(plural(1, 'file'), '1 file')
  assert.equal(plural(2, 'file'), '2 files')
})

test('formatSize switches unit at 1 KB and 1 MB', () => {
  assert.equal(formatSize(0), '0 B')
  assert.equal(formatSize(1023), '1023 B')
  assert.equal(formatSize(1024), '1.0 KB')
  assert.equal(formatSize(1536), '1.5 KB')
  assert.equal(formatSize(1024 * 1024), '1.0 MB')
  assert.equal(formatSize(5.25 * 1024 * 1024), '5.3 MB')
})

test('dates read Today, Yesterday, or the locale date', () => {
  const now = new Date(2026, 5, 15, 12, 0)
  const at = (days: number, hour: number): number =>
    new Date(2026, 5, 15 - days, hour, 30).getTime()
  assert.ok(formatDate(at(0, 9), now).startsWith('Today '))
  assert.ok(formatDate(at(1, 23), now).startsWith('Yesterday '))
  const older = formatDate(at(2, 9), now)
  assert.ok(!/^(Today|Yesterday)/.test(older))
  assert.ok(older.startsWith(new Date(at(2, 9)).toLocaleDateString()))
})

test('a narrow date column drops the date for recent days and the time for older ones', () => {
  const recent = Date.now() - 60_000
  const narrow = shortDate(recent, true)
  assert.ok(/\d:\d{2}/.test(narrow) && !/Today|Yesterday/.test(narrow))
  assert.equal(shortDate(recent, false), formatDate(recent))
  const old = new Date(2020, 0, 5, 14, 5).getTime()
  assert.equal(shortDate(old, true), new Date(old).toLocaleDateString())
})

test('relative times step from just now to days, then fall back to a date', () => {
  const now = 1_800_000_000_000
  const ago = (s: number): string => relativeTime(now - s * 1000, now)
  assert.equal(ago(10), 'just now')
  assert.equal(ago(5 * 60), '5 min ago')
  assert.equal(ago(3 * 3600), '3 h ago')
  assert.equal(ago(24 * 3600), '1 day ago')
  assert.equal(ago(10 * 86_400), '10 days ago')
  assert.equal(ago(40 * 86_400), new Date(now - 40 * 86_400_000).toLocaleDateString())
})

test('initials take the first and last word, and survive empty names', () => {
  assert.equal(initials('Ada Lovelace'), 'AL')
  assert.equal(initials('grace.brewster.hopper'), 'GH')
  assert.equal(initials('linus'), 'L')
  assert.equal(initials('  '), '?')
  assert.equal(initials(undefined as unknown as string), '?')
})

test('a name always maps to the same palette colour', () => {
  assert.equal(nameColor('Ada'), nameColor('Ada'))
  assert.ok(LANE_COLORS.includes(nameColor('Someone Else')))
  assert.equal(laneColor(0), LANE_COLORS[0])
  assert.equal(laneColor(LANE_COLORS.length + 2), LANE_COLORS[2])
})

test('paths split at the last slash', () => {
  assert.deepEqual(splitPath('src/core/a.ts'), { name: 'a.ts', dir: 'src/core' })
  assert.deepEqual(splitPath('a.ts'), { name: 'a.ts', dir: '' })
  assert.deepEqual(splitPath('/a.ts'), { name: 'a.ts', dir: '' })
})

test('lastLines skips blank lines and keeps the tail', () => {
  assert.equal(lastLines('a\n\nb\n  \nc\n', 2), 'b\nc')
  assert.equal(lastLines(undefined), '')
  assert.equal(lastLines('1\n2\n3\n4\n5\n6\n7\n'), '2\n3\n4\n5\n6\n7')
})

test('a full hash is shortened to 8 characters, any other revision is kept', () => {
  assert.equal(shortRev('0123456789abcdef0123456789abcdef01234567'), '01234567')
  assert.equal(shortRev('main'), 'main')
  assert.equal(shortRev('0123456789abcdef'), '0123456789abcdef')
  assert.equal(shortRev('refs/tags/v1.2'), 'v1.2')
  assert.equal(shortRev('refs/remotes/origin/dev'), 'origin/dev')
  assert.equal(shortRev('refs/notes/x'), 'refs/notes/x')
})
