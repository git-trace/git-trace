// Where git runs (plain folder or WSL), the command it is given, and how its output is collected.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import {
  GitError,
  buildCommand,
  gitConfig,
  hostPath,
  mapLimit,
  parseRepoPath,
  runGit,
  runGitBuffer,
} from './git-runner.ts'

const withRepo = async (body: (dir: string) => Promise<void>): Promise<void> => {
  const dir = mkdtempSync(path.join(tmpdir(), 'git-runner-'))
  try {
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
    execFileSync('git', ['config', 'demo.key', 'value one'], { cwd: dir })
    await body(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('a WSL share is split into distro and inside path; anything else is native', () => {
  assert.deepEqual(parseRepoPath('\\\\wsl.localhost\\Debian\\home\\me\\app\\'), {
    kind: 'wsl',
    distro: 'Debian',
    path: '/home/me/app',
  })
  assert.deepEqual(parseRepoPath('//wsl$/Fedora-40/srv'), {
    kind: 'wsl',
    distro: 'Fedora-40',
    path: '/srv',
  })
  assert.deepEqual(parseRepoPath('\\\\wsl.localhost\\Debian'), {
    kind: 'wsl',
    distro: 'Debian',
    path: '/',
  })
  assert.deepEqual(parseRepoPath('C:\\work\\repo'), { kind: 'native', path: 'C:\\work\\repo' })
  assert.deepEqual(parseRepoPath('/home/me/repo'), { kind: 'native', path: '/home/me/repo' })
})

test('paths printed by git become host paths, through the UNC share inside WSL on Windows', () => {
  const share = '\\\\wsl.localhost\\Debian\\home\\me\\app'
  assert.equal(hostPath(share, '/var/log/x', 'win32'), '\\\\wsl.localhost\\Debian\\var\\log\\x')
  assert.equal(
    hostPath(share, 'src/a.ts', 'win32'),
    '\\\\wsl.localhost\\Debian\\home\\me\\app\\src\\a.ts',
  )
  assert.equal(hostPath('/r/app', 'src/a.ts', 'linux'), path.join('/r/app', 'src/a.ts'))
  assert.equal(hostPath('/r/app', '/etc/hosts', 'linux'), '/etc/hosts')
  // A WSL share on a host that is not Windows is just a path.
  assert.equal(hostPath(share, 'x', 'linux'), path.join(share, 'x'))
})

test('git starts without prompts or editors, in the repository folder', () => {
  const cmd = buildCommand('/r/app', ['status', '--porcelain'], 'linux')
  assert.equal(cmd.file, 'git')
  assert.equal(cmd.cwd, '/r/app')
  const settings = ['core.quotepath=off', 'color.ui=never', 'core.pager=cat']
  const expected = [...settings.flatMap((value) => ['-c', value]), 'status', '--porcelain']
  assert.deepEqual(cmd.args, expected)
  assert.equal(cmd.env.GIT_TERMINAL_PROMPT, '0')
  assert.equal(cmd.env.GIT_EDITOR, 'true')
  assert.equal(cmd.env.GIT_OPTIONAL_LOCKS, '0')
  assert.equal(cmd.env.GIT_LITERAL_PATHSPECS, '1')
})

test('literal pathspecs can be switched off, and only that variable changes', () => {
  const on = buildCommand('/r/app', ['x'], 'linux', true)
  const off = buildCommand('/r/app', ['x'], 'linux', false)
  assert.equal('GIT_LITERAL_PATHSPECS' in off.env, false)
  const { GIT_LITERAL_PATHSPECS: _dropped, ...rest } = on.env
  assert.deepEqual(off.env, rest)
})

test('a WSL repository on Windows runs git through wsl.exe with the environment passed to env', () => {
  const cmd = buildCommand('\\\\wsl.localhost\\Debian\\home\\me\\app', ['log', '-1'], 'win32')
  assert.match(cmd.file, /^wsl\.exe$/)
  assert.equal(cmd.cwd, undefined)
  assert.deepEqual(cmd.env, {})
  assert.deepEqual(cmd.args.slice(0, 6), ['-d', 'Debian', '--cd', '/home/me/app', '--exec', 'env'])
  const gitAt = cmd.args.indexOf('git')
  assert.ok(cmd.args.slice(6, gitAt).includes('GIT_TERMINAL_PROMPT=0'))
  assert.ok(cmd.args.slice(6, gitAt).includes('GIT_LITERAL_PATHSPECS=1'))
  assert.deepEqual(cmd.args.slice(-2), ['log', '-1'])
})

test('GitError carries a stable code and what git printed', () => {
  const plain = new GitError('boom')
  assert.deepEqual([plain.code, plain.stderr, plain.exitCode], ['git_failed', '', null])
  const full = new GitError('bad', { code: 'x', stderr: 'e', exitCode: 128 })
  assert.deepEqual([full.code, full.stderr, full.exitCode], ['x', 'e', 128])
  assert.ok(full instanceof Error)
})

test('mapLimit keeps the order of the items and never exceeds the limit', async () => {
  let running = 0
  let peak = 0
  const out = await mapLimit([30, 5, 20, 1, 10, 2], 3, async (ms) => {
    running++
    peak = Math.max(peak, running)
    await new Promise((resolve) => setTimeout(resolve, ms))
    running--
    return ms * 2
  })
  assert.deepEqual(out, [60, 10, 40, 2, 20, 4])
  assert.ok(peak <= 3 && peak > 1)
  assert.deepEqual(await mapLimit([], 4, async (x) => x), [])
})

test('mapLimit rejects when one of the calls rejects', async () => {
  await assert.rejects(
    mapLimit([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('two failed')
      return n
    }),
    /two failed/,
  )
})

test('runGit reads output, accepts listed exit codes and reports git failures', async () => {
  await withRepo(async (dir) => {
    assert.equal(await gitConfig(dir, 'demo.key'), 'value one')
    assert.equal(await gitConfig(dir, 'demo.absent'), '')
    await assert.rejects(runGit(dir, ['rev-parse', '--verify', 'nope']), (err: unknown) => {
      assert.ok(err instanceof GitError)
      assert.equal(err.exitCode, 128)
      assert.ok(err.message.length > 0)
      return true
    })
    assert.equal(
      await runGit(dir, ['rev-parse', '--verify', 'nope'], { okExitCodes: [0, 128] }),
      '',
    )
  })
})

test('runGit feeds input on stdin', async () => {
  await withRepo(async (dir) => {
    const sha = await runGit(dir, ['hash-object', '--stdin'], { input: 'hello\n' })
    assert.equal(sha.trim(), 'ce013625030ba8dba906f756967f9e9ca394464a')
  })
})

test('output past maxBytes is cut and still resolves', async () => {
  await withRepo(async (dir) => {
    const text = 'x'.repeat(5000)
    const whole = await runGitBuffer(dir, ['hash-object', '--stdin', '-w'], { input: text })
    assert.equal(whole.length, 41)
    const cut = await runGitBuffer(dir, ['hash-object', '--stdin'], { input: text, maxBytes: 10 })
    assert.equal(cut.length, 10)
  })
})

test('a command that overruns its timeout is reported', async () => {
  await withRepo(async (dir) => {
    await assert.rejects(
      runGit(dir, ['-c', 'alias.nap=!sleep 5', 'nap'], { timeoutMs: 150 }),
      /timed out/,
    )
  })
})
