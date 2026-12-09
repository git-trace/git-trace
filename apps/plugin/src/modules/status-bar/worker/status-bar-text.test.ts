// Text, tone and tooltip of the status bar item.
import { assert, test } from 'orca/testing'
import { describeStatus, type BarStatus } from './status-bar-text.ts'

const status = (patch: Partial<BarStatus> = {}): BarStatus => ({
  branch: 'dev',
  oid: 'f'.repeat(40),
  upstream: null,
  ahead: 0,
  behind: 0,
  files: [],
  ...patch,
})

const file = { path: 'a.ts' } as BarStatus['files'][number]

test('a clean branch without upstream is neutral', () => {
  const bar = describeStatus('proj', status())
  assert.equal(bar.text, 'dev')
  assert.equal(bar.tone, 'neutral')
  assert.equal(
    bar.tooltip,
    'proj: dev\nNo upstream branch\nNo changes to tracked files\nClick to fetch',
  )
})

test('arrows, the dirty star and the warning tone when behind', () => {
  const bar = describeStatus(
    'proj',
    status({ upstream: 'origin/dev', ahead: 2, behind: 3, files: [file, file] }),
  )
  assert.equal(bar.text, 'dev ↑2 ↓3 *')
  assert.equal(bar.tone, 'warning')
  assert.equal(
    bar.tooltip,
    'proj: dev\nTracking origin/dev\n2 outgoing, 3 incoming\n2 changed files\nClick to fetch',
  )
})

test('ahead only is accented, one file is singular', () => {
  const bar = describeStatus('p', status({ upstream: 'origin/dev', ahead: 1, files: [file] }))
  assert.equal(bar.tone, 'accent')
  assert.match(bar.tooltip ?? '', /1 changed file\n/)
})

test('a detached head shows a short hash, an empty repository says so', () => {
  assert.equal(describeStatus('p', status({ branch: null })).text, 'detached ' + 'f'.repeat(8))
  assert.equal(describeStatus('p', status({ branch: null, oid: null })).text, 'no commits')
})
