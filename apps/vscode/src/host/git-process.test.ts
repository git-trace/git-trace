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
}

/** What `git` prints when VS Code's Git extension and the `git.path` setting answer so. */
const whichRuns = async (extension: object | undefined, setting: unknown): Promise<string> => {
  const { locateGit, runGit } = await loadOnVscode<Runner>('host/git-process.testkit.ts', {
    extensions: { getExtension: () => extension },
    workspace: { getConfiguration: () => ({ get: () => setting }) },
  })
  await locateGit()
  return (await runGit(root, ['version'])).trim()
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
