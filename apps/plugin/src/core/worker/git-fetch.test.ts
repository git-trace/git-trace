// The turns that fetches of one repository take, and a fetch and a pull kept apart where git is too old to
// keep them apart itself. What a pull gets beside a fetch is in modules/branches/worker/pull-beside-fetch.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { fetchInTurn, pullBesideFetch } from './git-fetch.ts'

/** Turns the minutes that a fetch waits for another one into a second. Shorter waits stay as they are. */
const SPEED = 300
const realTimeout = globalThis.setTimeout
const wait = (ms: number): Promise<void> => new Promise((done) => realTimeout(done, ms))
const realNow = Date.now
const began = realNow()
let later = 0
Object.assign(globalThis, {
  setTimeout: (fn: () => void, ms = 0) => realTimeout(fn, ms > 100_000 ? ms / SPEED : ms),
})
Date.now = () => began + (realNow() - began) * SPEED + later

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

const until = async (isTrue: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 100 && !isTrue(); turn++) await wait(50)
}

const posix = process.platform !== 'win32'

type Slow = {
  repo: string
  /** What the remote noted: "start" and "end" of each connection. */
  log: () => string
  /** Lets every connection go on, also later ones. */
  go: () => void
  /** From here on `git version` says this, and an old one does not know the option either. */
  pretend: (version: string) => void
}

/** A repository whose remote waits, before it answers, until it is told to go on. */
const withSlowRemote = async (body: (slow: Slow) => Promise<void>): Promise<void> => {
  const root = mkdtempSync(path.join(tmpdir(), 'fetch-test-'))
  const at = (name: string): string => path.join(root, name)
  const script = (name: string, ...lines: string[]): void => {
    writeFileSync(at(name), ['#!/bin/sh', ...lines, ''].join('\n'))
    chmodSync(at(name), 0o755)
  }
  const { PATH } = process.env
  const goOn = (): void => writeFileSync(at('go'), '')
  try {
    git(root, 'init', '-q', '-b', 'main', at('first'))
    const identity = ['-c', 'user.name=Dev', '-c', 'user.email=dev@example.test']
    git(at('first'), ...identity, 'commit', '-q', '--allow-empty', '-m', 'first')
    git(root, 'clone', '-q', at('first'), at('repo'))
    script(
      'server',
      `echo start >> '${at('log')}'`,
      `until [ -e '${at('go')}' ]; do sleep 0.05; done`,
      `echo end >> '${at('log')}'`,
      'git-upload-pack "$@"',
    )
    git(at('repo'), 'config', 'remote.origin.uploadpack', `'${at('server')}'`)
    const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    const pretend = (version: string): void => {
      const isOld = Number(version.split('.')[1]) < 41
      script(
        'git',
        'for arg; do case "$arg" in',
        `version) echo 'git version ${version}'; exit;;`,
        isOld ? '--no-write-fetch-head) echo "unknown option" >&2; exit 129;;' : '',
        'esac; done',
        `exec '${real}' "$@"`,
      )
      process.env.PATH = `${root}:${PATH}`
    }
    const log = (): string =>
      existsSync(at('log')) ? readFileSync(at('log'), 'utf8').replace(/\n/g, ' ') : ''
    await body({ repo: at('repo'), log, go: goOn, pretend })
  } finally {
    process.env.PATH = PATH
    goOn()
    await wait(100)
    rmSync(root, { recursive: true, force: true })
  }
}

test('fetches of one repository run one after the other, a background one not at all', async () => {
  if (!posix) return
  await withSlowRemote(async ({ repo, log, go }) => {
    const first = fetchInTurn(repo, [], true)
    await until(() => log() !== '')
    const second = fetchInTurn(repo, [])
    assert.equal(await fetchInTurn(repo, [], true), null)
    await wait(200)
    assert.equal(log(), 'start ')
    go()
    await Promise.all([first, second])
    assert.equal(log(), 'start end start end ')
    assert.notEqual(await fetchInTurn(repo, [], true), null)
  })
})

test('a fetch that never ends does not hold back the next one for good', async () => {
  if (!posix) return
  await withSlowRemote(async ({ repo, log, go }) => {
    const hanging = [fetchInTurn(repo, [], true)]
    await until(() => log() !== '')
    // Someone presses Fetch and gets a turn after a few minutes, though nothing has ended.
    hanging.push(fetchInTurn(repo, []))
    await wait(300)
    assert.equal(log(), 'start ')
    await until(() => log() === 'start start ')
    assert.equal(log(), 'start start ')
    // A background fetch is more patient, but not for ever either.
    assert.equal(await fetchInTurn(repo, [], true), null)
    later += 4 * 3_600_000
    hanging.push(fetchInTurn(repo, [], true))
    await until(() => log() === 'start start start ')
    assert.equal(log(), 'start start start ')
    go()
    await Promise.all(hanging)
  })
})

const refusedFor = (running: string) => (err: unknown) => {
  const { message, code } = err as Error & { code: string }
  assert.match(message, new RegExp(`^A ${running} is still running in this repository, and Git `))
  assert.match(message, /To stop it, run in a terminal: kill -INT -\d+$/)
  return code === 'conflict'
}

test('with a git that cannot keep them apart, a pull is refused while a fetch is at work', async () => {
  if (!posix) return
  for (const version of ['2.25.1', '2.34.1', '2.39.5 (Apple Git-154)', '2.40.4'])
    await withSlowRemote(async ({ repo, log, go, pretend }) => {
      pretend(version)
      const fetching = fetchInTurn(repo, [], true)
      await until(() => log() !== '')
      await assert.rejects(pullBesideFetch(repo, ['pull']), refusedFor('fetch'))
      go()
      await fetching
      assert.match(await pullBesideFetch(repo, ['pull']), /Already up to date/)
    })
})

test('with such a git a fetch does not start beside a pull either', async () => {
  if (!posix) return
  await withSlowRemote(async ({ repo, log, go, pretend }) => {
    pretend('2.34.1')
    const pulling = pullBesideFetch(repo, ['pull'])
    await until(() => log() !== '')
    await assert.rejects(fetchInTurn(repo, []), refusedFor('pull'))
    assert.equal(await fetchInTurn(repo, [], true), null)
    assert.equal(log(), 'start ')
    go()
    await pulling
    assert.notEqual(await fetchInTurn(repo, [], true), null)
  })
})

test('from 2.41 on both run at once', async () => {
  if (!posix) return
  await withSlowRemote(async ({ repo, log, go, pretend }) => {
    pretend('2.41.0.windows.3')
    const both = [fetchInTurn(repo, []), pullBesideFetch(repo, ['pull'])]
    await until(() => log() === 'start start ')
    assert.equal(log(), 'start start ')
    go()
    await Promise.all(both)
  })
})
