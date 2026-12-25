// Git writes run to their end: what they print and how they fail, that they go on without the process
// that started them, that none waits for a keyboard, and that the way to stop one does stop it.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { GitError } from './git-runner.ts'
import { stopHint, stopText, writeGit } from './git-write.ts'

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

const until = async (what: string, isTrue: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 200; turn++) {
    if (isTrue()) return
    await wait(50)
  }
  assert.fail(`waited ten seconds for: ${what}`)
}

const commit = (repo: string, name: string, text: string, subject: string): void => {
  writeFileSync(path.join(repo, name), text)
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', subject)
}

/** A folder of its own, with a repository that has one commit in `repo`. */
const withRepo = async (body: (repo: string, root: string) => Promise<void>): Promise<void> => {
  const root = mkdtempSync(path.join(tmpdir(), 'write-test-'))
  const repo = path.join(root, 'repo')
  try {
    git(root, 'init', '-q', '-b', 'main', repo)
    git(repo, 'config', 'user.email', 'dev@example.test')
    git(repo, 'config', 'user.name', 'Dev')
    commit(repo, 'a.txt', 'one\n', 'first')
    await body(repo, root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const preCommit = (repo: string, ...lines: string[]): void => {
  const file = path.join(repo, '.git', 'hooks', 'pre-commit')
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, ['#!/bin/sh', ...lines, ''].join('\n'))
  chmodSync(file, 0o755)
}

const headOf = (repo: string): string => git(repo, 'log', '-1', '--format=%s').trim()

/** A git command that only sleeps. */
const nap = (seconds: number): string[] => ['-c', `alias.nap=!sleep ${seconds}`, 'nap']

const EMPTY_COMMIT = ['commit', '--allow-empty', '-m', 'next']

test('it resolves with what git printed, and gives git its input', async () => {
  await withRepo(async (repo) => {
    const hash = await writeGit(repo, ['hash-object', '--stdin'], { input: 'one\n' })
    assert.equal(hash, git(repo, 'hash-object', 'a.txt'))
    await writeGit(repo, ['commit', '-q', '--allow-empty', '-F', '-'], { input: 'sửa lỗi 🐛' })
    assert.equal(headOf(repo), 'sửa lỗi 🐛')
  })
})

test('it leaves none of the files it prints into behind', async () => {
  const left = (): string[] => readdirSync(tmpdir()).filter((name) => name.startsWith('git-trace-'))
  const before = new Set(left())
  await withRepo(async (repo) => {
    await writeGit(repo, ['hash-object', '--stdin'], { input: 'x' })
    await assert.rejects(writeGit(repo, ['checkout', 'nope']))
  })
  const added = left().filter((name) => !before.has(name))
  assert.deepEqual(added, [])
})

test('a failure says what git and its hooks said', async () => {
  await withRepo(async (repo) => {
    // The second line empties the file git prints into first, as `>` does.
    preCommit(repo, 'echo "2 problems"', 'echo "fix them first" > /dev/stderr', 'exit 1')
    await assert.rejects(
      writeGit(repo, EMPTY_COMMIT),
      (err: unknown) => err instanceof GitError && /fix them first/.test(err.message),
    )
    assert.equal(headOf(repo), 'first')
    // An exit code that is an answer, not a failure.
    writeFileSync(path.join(repo, 'a.txt'), 'two\n')
    assert.equal(await writeGit(repo, ['diff', '--quiet'], { okExitCodes: [0, 1] }), '')
    await assert.rejects(writeGit(repo, ['diff', '--quiet']))
  })
  await assert.rejects(writeGit('/no/such/folder', ['status']), /Could not run git/)
})

test('nothing a write starts can wait for a keyboard', async () => {
  await withRepo(async (repo, root) => {
    const said = path.join(root, 'said.txt')
    // `read` would wait for a line if there were anything to read one from.
    preCommit(
      repo,
      `(read answer && echo typed || echo nothing to read) > '${said}'`,
      `(: < /dev/tty) 2> /dev/null && echo a terminal >> '${said}'`,
      'exit 0',
    )
    await writeGit(repo, EMPTY_COMMIT)
    assert.equal(readFileSync(said, 'utf8'), 'nothing to read\n')
  })
})

test('stopping it from a terminal ends git and its hook, and says so', async () => {
  if (process.platform === 'win32') return
  await withRepo(async (repo, root) => {
    const [started, survived] = ['started', 'survived'].map((name) => path.join(root, name))
    preCommit(repo, `touch '${started}'`, 'sleep 1', `touch '${survived}'`)
    assert.equal(stopHint(repo), '')
    const failed = assert.rejects(writeGit(repo, EMPTY_COMMIT), /git was stopped \(SIGINT\)/)
    await until('the hook', () => existsSync(started))
    const [, command] = /run in a terminal: (.+)$/.exec(stopHint(repo)) ?? []
    execFileSync('sh', ['-c', command])
    await failed
    assert.equal(stopHint(repo), '')
    await wait(1200)
    assert.equal(existsSync(survived), false)
    assert.equal(headOf(repo), 'first')
    assert.equal(existsSync(path.join(repo, '.git', 'index.lock')), false)
  })
})

test('a fetch beside another write has its own way to be stopped', async () => {
  await withRepo(async (repo) => {
    const asked = writeGit(repo, nap(1))
    await until('the write', () => stopHint(repo) !== '')
    const hint = stopHint(repo)
    const fetch = writeGit(repo, nap(2), { lane: 'fetch' })
    await until('the fetch', () => stopHint(repo, 'fetch') !== '')
    assert.equal(stopHint(repo), hint)
    assert.equal(stopHint(repo, 'fetch') === hint, false)
    await asked
    assert.equal(stopHint(repo), '')
    assert.match(stopHint(repo, 'fetch'), /To stop it/)
    await fetch
    assert.equal(stopHint(repo, 'fetch'), '')
  })
})

test('each system has its own way to stop it', () => {
  assert.match(stopText('/r', 42, 'linux'), /kill -INT -42$/)
  assert.match(stopText('/r', 42, 'darwin'), /kill -INT -42$/)
  assert.match(stopText('C:\\r', 42, 'win32'), /taskkill \/T \/F \/PID 42$/)
  // The process Windows sees is not git there, and ending it would leave git behind.
  assert.match(stopText('\\\\wsl.localhost\\Debian\\r', 42, 'win32'), /in a terminal of Debian/)
})

/** Starts a write in a process of its own, as the worker is one. */
const startElsewhere = (repo: string, args: string[]): ChildProcess => {
  const url = JSON.stringify(new URL('./git-write.ts', import.meta.url).href)
  const code = `import(${url}).then((m) => m.writeGit(...${JSON.stringify([repo, args])}))`
  const own = process.execArgv.filter((arg) => !arg.startsWith('--test'))
  return spawn(process.execPath, [...own, '-e', code], { stdio: ['ignore', 'ignore', 'ignore'] })
}

test('a pull goes on to its end when the worker that started it is killed', async () => {
  if (process.platform === 'win32') return
  await withRepo(async (origin, root) => {
    const repo = path.join(root, 'clone')
    const started = path.join(root, 'started')
    const note = path.join(repo, 'note.txt')
    git(root, 'clone', '-q', origin, repo)
    commit(origin, 'b.txt', 'b\n', 'second')
    git(repo, 'config', 'user.email', 'dev@example.test')
    git(repo, 'config', 'user.name', 'Dev')
    commit(repo, 'mine.txt', 'mine\n', 'mine')
    // It prints as well: into a pipe that nobody reads any more, that would end it.
    const slow = `touch '${started}'; echo busy >&2; sleep 1; echo done >&2; cat`
    git(repo, 'config', 'filter.slow.clean', 'cat')
    git(repo, 'config', 'filter.slow.smudge', slow)
    writeFileSync(path.join(repo, '.git', 'info', 'attributes'), 'b.txt filter=slow\n')
    writeFileSync(note, 'not committed yet\n')
    git(repo, 'add', 'note.txt')
    const worker = startElsewhere(repo, ['pull', '--rebase', '--autostash'])
    try {
      await until('the filter', () => existsSync(started))
      // Put aside: from here on, a pull that is cut short loses it.
      assert.equal(existsSync(note), false)
      worker.kill('SIGKILL')
      const state = path.join(repo, '.git', 'rebase-merge')
      await until('the end of the pull', () => existsSync(note) && !existsSync(state))
      assert.equal(git(repo, 'log', '--format=%s'), 'mine\nsecond\nfirst\n')
      assert.equal(readFileSync(note, 'utf8'), 'not committed yet\n')
      assert.equal(git(repo, 'stash', 'list'), '')
    } finally {
      worker.kill('SIGKILL')
    }
  })
})
