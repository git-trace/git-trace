// The commit log view on a stand-in document: what the graph draws under a filter, and that the list
// goes on loading when reads of the log cross each other.
import { assert, test } from 'orca/testing'
import type { Commit } from '#src/core/shared/git.types.ts'
import type { LogPage, LogQuery } from '#src/modules/log/log.types.ts'
import { LOG_ROW_H } from '../../../core/ui/ui.constants.ts'
import { installFakePanel } from '../../../core/ui/fake-dom.testkit.ts'
import { emptyFilters, type Filters, state } from '../../../shell/panel.store.ts'
import { initLog, loadLog, refreshLog } from './log.view.ts'

const PAGE = 100

/** Commit n has two parents, one of them far away: a history with many open lanes. */
const commit = (n: number): Commit => ({
  hash: `c${n}`,
  parents: [`c${n + 1}`, `c${n + 500}`],
  author: 'Dev',
  email: 'dev@example.test',
  time: 0,
  refs: [],
  subject: `commit ${n}`,
})

const pageOf = ({ skip = 0, limit = PAGE }: LogQuery): LogPage => ({
  commits: Array.from({ length: limit }, (_, i) => commit(skip + i)),
  hasMore: true,
})

/** Answers wait here while `hold` is on, so a test decides which read comes back first. */
type Waiting = { query: LogQuery; answer: () => void; fail: (message: string) => void }
let hold = false
let waiting: Waiting[] = []

const panel = installFakePanel(({ name, input }) => {
  if (name === 'avatars.get') return { avatars: {} }
  if (name !== 'git.log') return []
  if (!hold) return pageOf(input)
  return new Promise((resolve, reject) => {
    waiting.push({
      query: input,
      answer: () => resolve(pageOf(input)),
      fail: (message) => reject(new Error(message)),
    })
  })
})
initLog()

const show = async (filters: Partial<Filters> = {}): Promise<void> => {
  hold = false
  waiting = []
  panel.find('#rows').scrollTop = 0
  Object.assign(state, { repo: '/work/app', pageSize: PAGE, selected: null })
  state.filters = { ...emptyFilters(), ...filters }
  await loadLog(false)
}

const scrollToEnd = async (): Promise<void> => {
  const rows = panel.find('#rows')
  rows.scrollTop = state.commits.length * LOG_ROW_H
  rows.fire('scroll')
  await panel.settle()
}

const linesDrawn = (): number =>
  state.rows.reduce((sum, r) => sum + r.passes.length + r.merges.length + r.parents.length, 0)
const widest = (): number => Math.max(...state.rows.map((r) => r.width))

for (const [what, filters] of Object.entries({
  author: { author: 'Dev' },
  date: { since: '1 week ago' },
  message: { text: 'fix', kind: 'message' },
  file: { text: 'a.ts', kind: 'file' },
  'changed text': { text: 'answer', kind: 'content' },
} satisfies Record<string, Partial<Filters>>))
  test(`a log filtered by ${what} shows dots without lines, on every page`, async () => {
    await show(filters)
    await scrollToEnd()
    assert.equal(state.rows.length, 2 * PAGE)
    assert.equal(linesDrawn(), 0)
    assert.equal(widest(), 1)
    assert.ok(state.rows.every((row) => row.col === 0 && !row.hasTop))
  })

test('the whole log and the log of one branch keep their graph', async () => {
  for (const filters of [{}, { ref: 'main' }]) {
    await show(filters)
    assert.ok(linesDrawn() > PAGE)
    assert.ok(widest() > 1)
  }
})

/** Loads the first page, then scrolls to its end with the answers held back. */
const nextPageUnderWay = async (): Promise<Waiting> => {
  await show()
  hold = true
  await scrollToEnd()
  assert.deepEqual(
    waiting.map((w) => w.query.skip),
    [PAGE],
  )
  return waiting[0]
}

test('a refresh that crosses the next page does not leave the list loading for ever', async () => {
  const nextPage = await nextPageUnderWay()
  const refreshing = refreshLog()
  await panel.settle()
  const refresh = waiting[1]
  assert.equal(refresh.query.skip, 0)
  refresh.answer()
  nextPage.answer()
  await refreshing
  await panel.settle()

  // The refresh made that page void, and nothing changed; the page is asked for once more.
  assert.deepEqual(
    waiting.slice(2).map((w) => w.query.skip),
    [PAGE],
  )
  waiting[2].answer()
  await panel.settle()
  assert.equal(state.commits.length, 2 * PAGE)
  assert.equal(state.loadingLog, false)
})

test('a refresh that fails lets the list go on loading too', async () => {
  await nextPageUnderWay()
  const refreshing = refreshLog()
  await panel.settle()
  waiting[1].fail('the worker is busy')
  await assert.rejects(refreshing, /the worker is busy/)
  await panel.settle()
  assert.equal(waiting.length, 3)
  waiting[2].answer()
  await panel.settle()
  assert.equal(state.commits.length, 2 * PAGE)
})

test('scrolling during a refresh asks for the next page once the refresh is done', async () => {
  await show()
  hold = true
  const refreshing = refreshLog()
  await scrollToEnd()
  assert.equal(waiting.length, 1)
  waiting[0].answer()
  await refreshing
  await panel.settle()
  assert.deepEqual(
    waiting.slice(1).map((w) => w.query.skip),
    [PAGE],
  )
})
