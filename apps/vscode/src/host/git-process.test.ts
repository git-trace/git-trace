// The git the extension runs is the one VS Code uses, wherever it is.
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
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
  runGit: (repo: string, args: string[]) => Promise<string>
  writeGit: (repo: string, args: string[], options?: { input: string }) => Promise<string>
}

/** The runners once VS Code's Git extension and the `git.path` setting have answered so. */
const gitWith = async (extension: object | undefined, setting: unknown, ofFolder?: unknown) => {
  const { locateGit, ...runners } = await loadOnVscode<Runner>('host/git-process.testkit.ts', {
    extensions: { getExtension: () => extension },
    workspace: {
      getConfiguration: () => ({
        get: () => ofFolder ?? setting,
        inspect: () => ({ key: 'git.path', globalValue: setting, workspaceValue: ofFolder }),
      }),
    },
  })
  await locateGit()
  return runners
}

/** Which git reads and writes both run. */
const whichRuns = async (...answers: Parameters<typeof gitWith>): Promise<string> => {
  const { runGit, writeGit } = await gitWith(...answers)
  const read = (await runGit(root, ['version'])).trim()
  assert.equal((await writeGit(root, ['version'])).trim(), read)
  return read
}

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
  assert.match(await whichRuns(undefined, null, planted), /^git version/)
})

test('git started for a write prints into files and has a session of its own', posix, async () => {
  // Says what it was started with: where its output goes, and whether it leads its process group.
  const probe = makeGit('probe')
  writeFileSync(
    probe,
    `#!/bin/sh
[ -p /dev/fd/1 ] || [ -S /dev/fd/1 ] || echo file
[ "$(ps -o pgid= -p $$ | tr -d ' ')" = $$ ] && echo leader
for last; do :; done
echo "$last"
cat
`,
  )
  const { writeGit } = await gitWith(undefined, probe)
  assert.equal(await writeGit(root, ['add'], { input: 'typed' }), 'file\nleader\nadd\ntyped')
})
