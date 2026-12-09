// Opens the merge editor in a full editor tab. Orca opens editors on files, so a conflict becomes a
// tiny JSON stub (repository + path) in a folder git never lists; the editor reads it and asks the worker.
import { appendFile, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { MergeStub } from '#src/shared/git.types.ts'
import { assertPaths } from './git-guards.ts'
import { GitError, hostPath, runGit } from './git-runner.ts'
import { localWorkspaces } from './workspaces.ts'

export const STUB_EXT = '.gittrace'
const STUB_DIR = 'git-trace'
const MAX_AGE_MS = 2 * 24 * 3600_000

/**
 * Where stubs go, relative to the worktree: inside .git when it is a folder (the main worktree),
 * else a .git-trace folder listed in the repository's exclude file (a linked worktree).
 */
const stubFolder = async (repo: string): Promise<string> => {
  const dotGit = await stat(path.join(repo, '.git')).catch(() => null)
  if (dotGit?.isDirectory()) return path.join('.git', STUB_DIR)
  const exclude = hostPath(
    repo,
    (await runGit(repo, ['rev-parse', '--git-path', 'info/exclude'])).trim(),
  )
  const current = await readFile(exclude, 'utf8').catch(() => '')
  const line = `/.${STUB_DIR}/`
  if (!current.split(/\r?\n/).includes(line)) {
    await mkdir(path.dirname(exclude), { recursive: true })
    await appendFile(exclude, `${current && !current.endsWith('\n') ? '\n' : ''}${line}\n`)
  }
  return `.${STUB_DIR}`
}

/** Removes our own stubs older than two days: regular files with our extension, nothing else. */
const sweep = async (dir: string): Promise<void> => {
  for (const entry of await readdir(dir).catch(() => [] as string[])) {
    if (!entry.endsWith(STUB_EXT)) continue
    const file = path.join(dir, entry)
    const st = await stat(file).catch(() => null)
    if (st?.isFile() && Date.now() - st.mtimeMs > MAX_AGE_MS)
      await unlink(file).catch(() => undefined)
  }
}

/** A stub name per conflicted path: same file names in two folders get their own tabs. */
const stubName = async (dir: string, conflictPath: string): Promise<string> => {
  const base = `${path.posix.basename(conflictPath)} (merge)`
  for (let n = 1; n < 50; n++) {
    const name = `${base}${n > 1 ? ` ${n}` : ''}${STUB_EXT}`
    const existing = await readFile(path.join(dir, name), 'utf8').catch(() => null)
    if (existing === null) return name
    try {
      if ((JSON.parse(existing) as MergeStub).path === conflictPath) return name
    } catch {
      // not ours to reuse: try the next name
    }
  }
  throw new GitError('Too many merge tabs for files with this name')
}

export const openMergeTab = async (
  orca: OrcaWorkerApi,
  repo: string,
  conflictPath: string,
): Promise<boolean> => {
  assertPaths([conflictPath])
  if (conflictPath.split('/').includes('..')) throw new GitError('Invalid path')
  const workspace = (await localWorkspaces(orca)).find((w) => w.path === repo)
  if (!workspace) throw new GitError('This repository is not open in Orca')
  const folder = await stubFolder(repo)
  const dir = path.join(repo, folder)
  await mkdir(dir, { recursive: true })
  await sweep(dir)
  const name = await stubName(dir, conflictPath)
  const stub: MergeStub = { v: 1, repo, path: conflictPath }
  await writeFile(path.join(dir, name), JSON.stringify(stub))
  await orca.host.call('editor.open', { workspaceId: workspace.id, path: path.join(folder, name) })
  return true
}
