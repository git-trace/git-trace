// The panel's own code talking to the real worker, with Orca's limits on messages in between: what a
// large repository or file needs must still get through.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { loadConflict, saveResult } from './modules/conflicts/ui/merge-transfer.service.ts'
import { measure, REQUEST_BYTES, withOrcaLimits, type Send } from './orca-limits.testkit.ts'
import * as entry from './worker.ts'

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' })

/** Runs `body` on a new repository, with the panel's `orca` connected to a worker through the limits. */
const connected = async (
  body: (repo: string, wire: { send: Send }) => Promise<void>,
): Promise<void> => {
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
  const wire = {
    send: withOrcaLimits((name, input) => worker.request(name as never, input as never)),
  }
  const request: Send = (...args) => wire.send(...args)
  Object.assign(globalThis, { orca: { plugin: { request } } })
  try {
    await body(repo, wire)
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
      await saveResult(repo, FILE, merged)
      assert.ok(readFileSync(path.join(repo, FILE), 'utf8') === merged)
      assert.equal(git(repo, 'ls-files', '-u'), '')
      assert.ok(git(repo, 'show', `:${FILE}`) === merged)
    })
  })

test('a save that breaks off half way writes nothing, and saving again works', async () => {
  await connected(async (repo, wire) => {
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
    await assert.rejects(saveResult(repo, FILE, merged), /the worker restarted/)
    assert.ok(readFileSync(file, 'utf8') === before[0])
    assert.equal(git(repo, 'ls-files', '-u'), before[1])

    wire.send = send
    await saveResult(repo, FILE, merged)
    assert.ok(readFileSync(file, 'utf8') === merged)
  })
})

test('a write that names parts the worker never got is refused before git runs', async () => {
  await connected(async (repo, { send }) => {
    stopOnLargeFile(repo, 40)
    const file = path.join(repo, FILE)
    const before = readFileSync(file, 'utf8')
    const upload = { id: 'gone', parts: 2 }
    await assert.rejects(
      send('git.action', { repo, op: 'writeResolved', path: FILE, upload }),
      /nothing was written/,
    )
    assert.ok(readFileSync(file, 'utf8') === before)
  })
})
