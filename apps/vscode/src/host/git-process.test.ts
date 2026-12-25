// The git the extension runs is the one VS Code uses, wherever it is.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { loadOnVscode } from '../host-bundle.testkit.ts'

const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'git-trace-git-')))
after(() => rmSync(root, { recursive: true, force: true }))

/** A git that only prints its name, so that a test sees which one ran. */
const makeGit = (name: string): string => {
  const file = path.join(root, name)
  writeFileSync(file, `#!/bin/sh\necho ${name}\n`)
  chmodSync(file, 0o755)
  return file
}

type Runner = {
  locateGit: () => Promise<void>
  runGit: (repo: string, args: string[], options?: { timeoutMs: number }) => Promise<string>
}

/** The runner once VS Code's Git extension and the `git.path` setting have answered so. */
const runnerWith = async (extension: object | undefined, setting: unknown, ofFolder?: unknown) => {
  const { locateGit, runGit } = await loadOnVscode<Runner>('host/git-process.testkit.ts', {
    extensions: { getExtension: () => extension },
    workspace: {
      getConfiguration: () => ({
        get: () => ofFolder ?? setting,
        inspect: () => ({ key: 'git.path', globalValue: setting, workspaceValue: ofFolder }),
      }),
    },
  })
  await locateGit()
  return runGit
}

const whichRuns = async (extension: object | undefined, setting: unknown): Promise<string> =>
  (await (await runnerWith(extension, setting))(root, ['version'])).trim()

const extensionWith = (getAPI: () => object) => ({ activate: async () => ({ getAPI }) })
const turnedOff = extensionWith(() => {
  throw new Error('Git model not found')
})

const posix = { skip: process.platform === 'win32' }

test('the git VS Code found is used', posix, async () => {
  const found = makeGit('found-by-vscode')
  const extension = extensionWith(() => ({ git: { path: found } }))
  assert.equal(await whichRuns(extension, null), 'found-by-vscode')
})

test('with the Git extension off, git.path names it, the first that exists', posix, async () => {
  const set = makeGit('named-in-settings')
  assert.equal(await whichRuns(turnedOff, set), 'named-in-settings')
  assert.equal(await whichRuns(undefined, ['/nowhere/git', set]), 'named-in-settings')
})

test('otherwise it is the git on the PATH', async () => {
  assert.match(await whichRuns(undefined, null), /^git version/)
  assert.match(await whichRuns(turnedOff, '/nowhere/git'), /^git version/)
})

test('a git.path that the opened folder sets is not run', posix, async () => {
  const planted = makeGit('planted')
  const runGit = await runnerWith(undefined, null, planted)
  assert.match(await runGit(root, ['version']), /^git version/)
})

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('the git of git.path is stopped with its hooks when its time is up', posix, async () => {
  const real = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  // A wrapper that stays: git is then a child of what was started, not the process itself.
  const wrapper = path.join(root, 'wrapped-git')
  writeFileSync(wrapper, `#!/bin/sh\n"${real}" "$@"\n`)
  chmodSync(wrapper, 0o755)
  const repo = path.join(root, 'repo')
  const hooks = path.join(root, 'hooks')
  const pids = path.join(root, 'pids')
  mkdirSync(repo)
  mkdirSync(hooks)
  const slow = `#!/bin/sh\nsleep 30 &\necho $PPID $$ $! > "${pids}"\nwait\n`
  writeFileSync(path.join(hooks, 'pre-commit'), slow, { mode: 0o755 })

  const runGit = await runnerWith(undefined, wrapper)
  await runGit(repo, ['init', '-q'])
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', `core.hooksPath=${hooks}`]
  const commit = [...identity, 'commit', '--allow-empty', '-qm', 'late']
  await assert.rejects(runGit(repo, commit, { timeoutMs: 600 }), {
    code: 'git_timeout',
    message: 'git commit timed out after 1 s',
  })
  const started = readFileSync(pids, 'utf8').trim().split(/\s+/).map(Number)
  assert.equal(started.length, 3)
  assert.deepEqual(started.filter(isAlive), [])
  await assert.rejects(runGit(repo, ['rev-parse', '--verify', 'HEAD']), 'no commit came after it')
})
