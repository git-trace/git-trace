// A repository with a remote and a teammate's clone of it, for the tests of pull and push.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const run = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

export const ctx = { pullMode: async () => 'merge' as const }

export const identify = (dir: string): void => {
  run(dir, 'config', 'user.email', 'dev@example.test')
  run(dir, 'config', 'user.name', 'Dev')
}

export const commitFile = (dir: string, name: string): void => {
  writeFileSync(path.join(dir, `${name}.txt`), `${name}\n`)
  run(dir, 'add', '-A')
  run(dir, 'commit', '-q', '-m', name)
}

export type Sandbox = { repo: string; other: string; root: string }

/**
 * A repository whose main tracks origin/main, and a second clone ("other") that can publish commits
 * to origin the way a teammate would.
 */
export const withRemote = async (body: (s: Sandbox) => Promise<void>): Promise<void> => {
  const root = mkdtempSync(path.join(tmpdir(), 'trace-sync-'))
  const origin = path.join(root, 'origin.git')
  const repo = path.join(root, 'repo')
  const other = path.join(root, 'other')
  try {
    run(root, 'init', '-q', '--bare', '-b', 'main', origin)
    run(root, 'init', '-q', '-b', 'main', repo)
    identify(repo)
    commitFile(repo, 'base')
    run(repo, 'remote', 'add', 'origin', origin)
    run(repo, 'push', '-q', '-u', 'origin', 'main')
    run(root, 'clone', '-q', origin, other)
    identify(other)
    await body({ repo, other, root })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** "origin/main", or '' for a branch without an upstream. */
export const upstreamOf = (repo: string, branch: string): string =>
  run(repo, 'for-each-ref', '--format=%(upstream:short)', `refs/heads/${branch}`).trim()

/** Subjects of the commits on a branch of the bare remote, newest first; [] when it does not exist. */
export const remoteSubjects = (root: string, branch: string): string[] => {
  try {
    return run(path.join(root, 'origin.git'), 'log', '--format=%s', `refs/heads/${branch}`, '--')
      .trim()
      .split('\n')
  } catch {
    return []
  }
}
