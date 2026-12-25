// The panel's own code talking to the real worker, with Orca's limits on messages in between: what a
// large repository or file needs must still get through.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { installFakePanel } from './core/ui/fake-dom.testkit.ts'
import { loadConflict, saveResult } from './modules/conflicts/ui/merge-transfer.service.ts'
import { initLog, loadLog, refreshLog } from './modules/log/ui/log.view.ts'
import { measure, REQUEST_BYTES, withOrcaLimits, type Send } from './orca-limits.testkit.ts'
import { state } from './shell/panel.store.ts'
import * as entry from './worker.ts'

/** What the panel's requests go through while a test runs. */
const wire: { send: Send } = { send: async () => null }
const { find } = installFakePanel(({ name, input }) => wire.send(name, input))
// Author pictures come from the network, which a test must not reach.
state.authorAvatars = false
initLog()

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' })

/** Runs `body` on a new repository, with the panel connected to a worker through the limits. */
const connected = async (body: (repo: string) => Promise<void>): Promise<void> => {
  const repo = mkdtempSync(path.join(tmpdir(), 'trace-limits-'))
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.email', 'dev@example.test')
  git(repo, 'config', 'user.name', 'Dev')
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [], truncated: false },
      'workspace.readContext': null,
      'statusBar.update': { ok: true },
    },
  })
  const worker = await mountWorker(entry, { host })
  wire.send = withOrcaLimits((name, input) => worker.request(name as never, input as never))
  try {
    await body(repo)
  } finally {
    await worker.deactivate()
    rmSync(repo, { recursive: true, force: true })
  }
}

/** About `kb` KiB of numbered lines, some outside ASCII; `tenth` replaces the tenth one. */
const longText = (kb: number, tenth: string): string => {
  const line = (n: number): string => (n === 10 ? tenth : `dòng ${n}: gộp nhánh 🌿 vào main`) + '\n'
  let text = ''
  for (let n = 0, size = 0; size < kb * 1024; n++) {
    text += line(n)
    size += Buffer.byteLength(line(n))
  }
  return text
}

const FILE = 'data.txt'

/** Stops a merge on a file of `kb` KiB both sides changed the tenth line of. */
const stopOnLargeFile = (repo: string, kb: number): void => {
  const commit = (tenth: string): void => {
    writeFileSync(path.join(repo, FILE), longText(kb, tenth))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', tenth)
  }
  commit('base')
  git(repo, 'checkout', '-q', '-b', 'topic')
  commit('theirs')
  git(repo, 'checkout', '-q', 'main')
  commit('ours')
  assert.throws(() => git(repo, 'merge', 'topic'))
}

test('a request at the limit passes and one byte more is refused, in the words of Orca', async () => {
  const send = withOrcaLimits(async () => null)
  const empty = measure({ name: 'x', input: { text: '' } }).bytes
  await send('x', { text: 'a'.repeat(REQUEST_BYTES - empty) })
  await assert.rejects(send('x', { text: 'a'.repeat(REQUEST_BYTES - empty + 1) }), /size limit/)
  const answers = (value: unknown) => withOrcaLimits(async () => value)('x', {})
  await assert.rejects(answers('a'.repeat(1024 * 1024 + 1)), /more than 1 MiB/)
  await answers(Array.from({ length: 9_999 }, () => ({})))
  await assert.rejects(answers(Array.from({ length: 10_000 }, () => ({}))), /10,000 objects/)
})

for (const kb of [40, 100, 300, 1000])
  test(`a conflict in a file of ${kb} KiB opens whole and its Result is saved whole`, async () => {
    await connected(async (repo) => {
      stopOnLargeFile(repo, kb)
      const conflict = await loadConflict(repo, FILE)
      assert.equal(conflict.whole, false)
      assert.ok(conflict.base === longText(kb, 'base'))
      assert.ok(conflict.ours === longText(kb, 'ours'))
      assert.ok(conflict.theirs === longText(kb, 'theirs'))
      assert.ok(conflict.current === readFileSync(path.join(repo, FILE), 'utf8'))

      const merged = longText(kb, 'ours and theirs')
      await saveResult(repo, conflict, merged)
      assert.ok(readFileSync(path.join(repo, FILE), 'utf8') === merged)
      assert.equal(git(repo, 'ls-files', '-u'), '')
      assert.ok(git(repo, 'show', `:${FILE}`) === merged)
    })
  })

test('a save that breaks off half way writes nothing, and saving again works', async () => {
  await connected(async (repo) => {
    stopOnLargeFile(repo, 200)
    const file = path.join(repo, FILE)
    const before = [readFileSync(file, 'utf8'), git(repo, 'ls-files', '-u')]
    const { send } = wire
    let parts = 0
    wire.send = async (name, input, options) => {
      if (name === 'merge.resultPart' && ++parts === 3) throw new Error('the worker restarted')
      return send(name, input, options)
    }
    const merged = longText(200, 'ours and theirs')
    const conflict = await loadConflict(repo, FILE)
    await assert.rejects(saveResult(repo, conflict, merged), /the worker restarted/)
    assert.ok(readFileSync(file, 'utf8') === before[0])
    assert.equal(git(repo, 'ls-files', '-u'), before[1])

    wire.send = send
    await saveResult(repo, conflict, merged)
    assert.ok(readFileSync(file, 'utf8') === merged)
  })
})

test('a write that names parts the worker never got is refused before git runs', async () => {
  await connected(async (repo) => {
    stopOnLargeFile(repo, 40)
    const file = path.join(repo, FILE)
    const before = readFileSync(file, 'utf8')
    const { stamp } = await loadConflict(repo, FILE)
    const upload = { id: 'gone', parts: 2 }
    await assert.rejects(
      wire.send('git.action', { repo, op: 'writeResolved', path: FILE, stamp, upload }),
      /nothing was written/,
    )
    assert.ok(readFileSync(file, 'utf8') === before)
  })
})

/** Adds `count` commits on main, in one go; `subject` words each of them. */
const addCommits = (repo: string, count: number, subject: (n: number) => string): void => {
  const known = git(repo, 'for-each-ref', 'refs/heads/main') !== ''
  const stream = Array.from({ length: count }, (_, n) => {
    const text = subject(n + 1)
    const from = n === 0 && known ? 'from refs/heads/main^0\n' : ''
    const time = 1_700_000_000 + (known ? 100_000 : 0) + n
    return `commit refs/heads/main\ncommitter Dev <dev@example.test> ${time} +0000\ndata ${Buffer.byteLength(text)}\n${text}\n${from}\n`
  })
  execFileSync('git', ['fast-import', '--quiet'], { cwd: repo, input: stream.join('') })
}

const subjects = (): string[] => state.commits.map((c) => c.subject)

/** `count` commits, newest first, as the log lists them. */
const newestFirst = (count: number): string[] =>
  Array.from({ length: count }, (_, n) => `commit ${count - n}`)

const until = async (done: () => boolean, what: string): Promise<void> => {
  for (let tries = 0; !done(); tries++) {
    if (tries > 400) throw new Error(`Waited too long for ${what}`)
    await new Promise((next) => setTimeout(next, 10))
  }
}

/** Scrolls to the end of what is loaded until the log has `count` rows. */
const scrollTo = async (count: number): Promise<void> => {
  const rows = find('#rows')
  while (state.commits.length < count) {
    const before = state.commits.length
    rows.scrollTop = before * 26
    rows.fire('scroll')
    await until(() => state.commits.length > before, `more than ${before} rows`)
  }
}

const showLog = async (repo: string, pageSize: number): Promise<void> => {
  Object.assign(state, { repo, pageSize, commits: [], rows: [], selected: null, hasMore: false })
  find('#logEmpty').hidden = true
  await loadLog(false)
  assert.equal(find('#logEmpty').hidden, true, find('#logEmpty').innerHTML)
}

test('the largest page size loads a long log, whatever one answer can hold', async () => {
  await connected(async (repo) => {
    addCommits(repo, 3_700, (n) => `commit ${n}`)
    await showLog(repo, 5_000)
    assert.deepEqual(subjects(), newestFirst(3_700))
    assert.equal(state.hasMore, false)
  })
})

test('a log scrolled past what one answer holds still refreshes, and keeps its rows', async () => {
  await connected(async (repo) => {
    addCommits(repo, 6_200, (n) => `commit ${n}`)
    await showLog(repo, 2_000)
    await scrollTo(6_000)
    assert.deepEqual(subjects(), newestFirst(6_200).slice(0, 6_000))

    // Nothing changed: the rows on show stay, also those beyond what a refresh reads again.
    const { rows } = state
    await refreshLog()
    assert.ok(state.rows === rows)

    addCommits(repo, 1, () => 'commit 6201')
    await refreshLog()
    assert.deepEqual(subjects(), newestFirst(6_201).slice(0, 6_000))
    assert.equal(state.hasMore, true)

    // Commits made since then move the place of every row; the next page still fits the ones on show.
    addCommits(repo, 2, (n) => `commit ${6_201 + n}`)
    await scrollTo(6_203)
    assert.deepEqual(subjects(), newestFirst(6_203))
  })
})

test('commits with very long subjects come in more answers instead of failing', async () => {
  await connected(async (repo) => {
    const long = 'lý do dài '.repeat(150)
    addCommits(repo, 900, (n) => `commit ${n} ${long}`)
    await showLog(repo, 900)
    assert.deepEqual(
      subjects().map((s) => s.slice(0, s.indexOf(' lý'))),
      newestFirst(900),
    )
  })
})
