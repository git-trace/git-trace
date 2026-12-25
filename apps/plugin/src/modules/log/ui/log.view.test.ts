// The commit log view on a stand-in document: what the graph draws under a filter, that the list goes on
// loading when reads of the log cross each other, and that its pages fit together when the log changes.
import { assert, test } from 'orca/testing'
import type { Commit } from '#src/core/shared/git.types.ts'
import type { LogPage, LogQuery } from '#src/modules/log/log.types.ts'
import { LOG_ROW_H } from '../../../core/ui/ui.constants.ts'
import { installFakePanel } from '../../../core/ui/fake-dom.testkit.ts'
import { emptyFilters, type Filters, state } from '../../../shell/panel.store.ts'
import { gotoCommit, initLog, loadLog, refreshLog, selectRow } from './log.view.ts'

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

/** The log of the repository, newest first. Without one it goes on for ever. */
let log: Commit[] | null = null
/** The worker ends an answer after this many commits, as it does when more would not fit. */
let fits = Infinity

const pageOf = ({ skip = 0, limit = PAGE }: LogQuery): LogPage => {
  const count = Math.min(limit, fits)
  const from = log ?? Array.from({ length: skip + count + 1 }, (_, i) => commit(i))
  return { commits: from.slice(skip, skip + count), hasMore: from.length > skip + count }
}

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
  log = null
  fits = Infinity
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
    [PAGE - 1],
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
    [PAGE - 1],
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
    [PAGE - 1],
  )
})

const notice = (): string => {
  const box = panel.find('#logEmpty')
  return box.hidden ? '' : box.innerHTML
}

/** Picks another filter, and a refresh starts before the log for it has come. */
const filterCrossedByRefresh = async (filters: Partial<Filters>): Promise<void> => {
  await scrollToEnd()
  hold = true
  Object.assign(state.filters, filters)
  void loadLog()
  void refreshLog().catch(() => undefined)
  await panel.settle()
}

test('a refresh that fails while the filter changes does not leave the old rows under it', async () => {
  await show()
  await filterCrossedByRefresh({ author: 'Someone Else' })
  for (const read of waiting) read.fail('the worker is busy')
  await panel.settle()
  assert.equal(state.commits.length, 0)
  assert.match(notice(), /the worker is busy/)

  // The next refresh reads the log of the new filter, and the message goes, also when it is empty.
  hold = false
  log = []
  await refreshLog()
  assert.match(notice(), /No matching commits/)
  log = [commit(7)]
  await refreshLog()
  assert.deepEqual(state.commits, log)
  assert.equal(notice(), '')
})

test('a refresh that takes over from a filter change shows the list as the filter would', async () => {
  await show()
  await filterCrossedByRefresh({ author: 'Dev' })
  for (const read of waiting) read.answer()
  await panel.settle()
  // The same commits as before, but a filtered log has no lines, and it starts at the top.
  assert.equal(state.commits.length, PAGE)
  assert.equal(linesDrawn(), 0)
  assert.equal(panel.find('#rows').scrollTop, 0)
})

/** Goes to a commit that is not loaded, and a refresh starts before the log has found it. */
const gotoCrossedByRefresh = async (): Promise<void> => {
  await show()
  hold = true
  log = [commit(9000)]
  void gotoCommit('c9000')
  void refreshLog().catch(() => undefined)
  await panel.settle()
}

test('a commit is selected also when a refresh starts while it is looked up', async () => {
  await gotoCrossedByRefresh()
  // Not a row of the list that is still on show: that one is about to be replaced.
  waiting[0].answer()
  await panel.settle()
  assert.equal(state.selected, null)
  waiting[1].answer()
  await panel.settle()
  assert.deepEqual(state.commits, log)
  assert.equal(state.selected, 'c9000')
  assert.deepEqual(panel.requests.filter((r) => r.name === 'git.details').at(-1)?.input, {
    repo: '/work/app',
    hash: 'c9000',
  })
})

test('a commit that was looked up in vain is selected when a later refresh finds it', async () => {
  await gotoCrossedByRefresh()
  for (const read of waiting) read.fail('the worker is busy')
  await panel.settle()
  assert.equal(state.selected, null)
  hold = false
  await refreshLog()
  assert.equal(state.selected, 'c9000')
})

test('a commit nobody waits for any more is not selected', async () => {
  await gotoCrossedByRefresh()
  // The person picks a filter instead; its log has nothing to do with that commit.
  hold = false
  log = null
  state.filters = { ...emptyFilters(), author: 'Dev' }
  await loadLog()
  assert.equal(state.selected, null)
  // Nor when the same search is made by hand later on.
  state.filters = { ...emptyFilters(), text: 'c9000' }
  await loadLog()
  assert.equal(state.selected, null)
  // A refresh after the commit was opened leaves another selection alone.
  await gotoCommit('c9000')
  assert.equal(state.selected, 'c0')
  selectRow(3)
  await refreshLog()
  assert.equal(state.selected, 'c3')
})

const history = (from: number, to: number): Commit[] =>
  Array.from({ length: to - from }, (_, i) => commit(from + i))
const hashes = (commits: Commit[]): string => commits.map((c) => c.hash).join(' ')

for (const [what, changed] of Object.entries({
  'commits were added above it': history(-3, 250),
  'commits were removed above it': history(2, 250),
  'another branch put a commit in the middle': [
    ...history(0, 50),
    commit(999),
    ...history(50, 250),
  ],
}))
  test(`the next page fits the rows on show when ${what}`, async () => {
    log = history(0, 250)
    await show()
    log = history(0, 250)
    await refreshLog()
    log = changed
    await scrollToEnd()
    await scrollToEnd()
    await scrollToEnd()
    assert.equal(hashes(state.commits), hashes(changed))
    assert.equal(state.hasMore, false)
    assert.equal(state.rows.length, changed.length)
  })

test('a page that comes in several answers has no repeated rows either', async () => {
  await show()
  log = history(0, 250)
  fits = 40
  hold = true
  const loading = loadLog(false)
  await panel.settle()
  waiting[0].answer()
  await panel.settle()
  log = history(-3, 250)
  hold = false
  waiting[1].answer()
  await loading
  assert.equal(hashes(state.commits), hashes(history(-3, PAGE - 3)))
})

test('the log goes on when an answer has room for one commit only', async () => {
  await show()
  log = history(0, 5)
  fits = 1
  await loadLog(false)
  assert.equal(hashes(state.commits), hashes(log))
  assert.equal(state.hasMore, false)
})

test('a change below the rows a refresh compares is read once, not again and again', async () => {
  await show()
  log = history(0, 5400)
  state.pageSize = 5200
  await loadLog(false)
  state.pageSize = PAGE
  log = log.filter((_, i) => i !== 5100)
  panel.requests.length = 0
  await scrollToEnd()
  assert.equal(hashes(state.commits.slice(5000)), hashes(log.slice(5000, state.commits.length)))
  assert.ok(panel.requests.filter((r) => r.name === 'git.log').length < 5)
})
