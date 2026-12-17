// Opens the merge and diff editors in full editor tabs. Orca opens editors on files, so each becomes a
// tiny JSON stub (repository + what to show) in a folder git never lists; the editor reads it and asks
// the worker.
import { appendFile, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import type { BlameStub } from '#src/modules/blame/blame.types.ts'
import type { DiffStub } from '#src/modules/diff/diff.types.ts'
import type { MergeStub } from '#src/modules/conflicts/conflicts.types.ts'
import { HOST_NAME } from '../shared/host-name.ts'
import { assertPaths, assertRev } from './git-guards.ts'
import { GitError, hostPath, runGit } from './git-runner.ts'
import { localWorkspaces } from '../../modules/workspaces/worker/workspaces.ts'

export const STUB_EXT = '.gittrace'
export const DIFF_EXT = '.gitdiff'
export const BLAME_EXT = '.gitblame'
const EXTS = [STUB_EXT, DIFF_EXT, BLAME_EXT]
const STUB_DIR = 'git-trace'
const MAX_AGE_MS = 2 * 24 * 3600_000
/** The stub every diff opens in unless a tab of its own is asked for, so clicking files keeps one tab. */
const SHARED_DIFF = `Diff${DIFF_EXT}`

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

/** Removes our own stubs older than two days: regular files with our extensions, nothing else. */
const sweep = async (dir: string): Promise<void> => {
  for (const entry of await readdir(dir).catch(() => [] as string[])) {
    if (!EXTS.some((ext) => entry.endsWith(ext))) continue
    const file = path.join(dir, entry)
    const st = await stat(file).catch(() => null)
    if (st?.isFile() && Date.now() - st.mtimeMs > MAX_AGE_MS)
      await unlink(file).catch(() => undefined)
  }
}

/** A stub name per subject: a stub that already shows the same thing is reused, so is its tab. */
const stubName = async (
  dir: string,
  base: string,
  ext: string,
  same: (existing: unknown) => boolean,
): Promise<string> => {
  for (let n = 1; n < 50; n++) {
    const name = `${base}${n > 1 ? ` ${n}` : ''}${ext}`
    const existing = await readFile(path.join(dir, name), 'utf8').catch(() => null)
    if (existing === null) return name
    try {
      if (same(JSON.parse(existing))) return name
    } catch {
      // not ours to reuse: try the next name
    }
  }
  throw new GitError('Too many tabs for files with this name')
}

const checkPath = (p: string): void => {
  assertPaths([p])
  if (p.split('/').includes('..')) throw new GitError('Invalid path')
}

/** Writes the stub and opens it in Orca's window; `shared` names a stub to overwrite instead. */
const openStub = async (
  orca: OrcaWorkerApi,
  repo: string,
  base: string,
  ext: string,
  stub: object,
  shared?: string,
): Promise<boolean> => {
  const workspace = (await localWorkspaces(orca)).find((w) => w.path === repo)
  if (!workspace) throw new GitError(`This repository is not open in ${HOST_NAME}`)
  const folder = await stubFolder(repo)
  const dir = path.join(repo, folder)
  await mkdir(dir, { recursive: true })
  await sweep(dir)
  const body = JSON.stringify(stub)
  const name = shared ?? (await stubName(dir, base, ext, (s) => JSON.stringify(s) === body))
  await writeFile(path.join(dir, name), body)
  await orca.host.call('editor.open', { workspaceId: workspace.id, path: path.join(folder, name) })
  return true
}

export const openMergeTab = (
  orca: OrcaWorkerApi,
  repo: string,
  conflictPath: string,
): Promise<boolean> => {
  checkPath(conflictPath)
  const stub: MergeStub = { v: 1, repo, path: conflictPath }
  return openStub(orca, repo, `${path.posix.basename(conflictPath)} (merge)`, STUB_EXT, stub)
}

/**
 * Opens a diff in the repository's shared diff tab, or in a tab of its own with newTab. tag says which
 * version a tab of its own is titled with ("a1b2c3d4", "staged", "changes").
 */
export const openDiffTab = async (
  orca: OrcaWorkerApi,
  stub: DiffStub,
  tag: string,
  newTab = false,
): Promise<boolean> => {
  const { path: file, oldPath, stash, hash } = stub.query
  if (!file && !stash && !hash) throw new GitError('No file to show')
  if (file) checkPath(file)
  if (oldPath) checkPath(oldPath)
  const base = file ? path.posix.basename(file) : stash ? 'stash' : 'changes'
  const title = `${base} (${tag.replace(/[\\/:*?"<>|]/g, '_')})`
  if (newTab) return openStub(orca, stub.repo, title, DIFF_EXT, stub)
  await openStub(orca, stub.repo, title, DIFF_EXT, { ...stub, sharedTag: tag }, SHARED_DIFF)
  orca.panels.post('diff.shared', { repo: stub.repo })
  return true
}

/** What the shared diff tab should show now; an open tab only holds the stub it was opened with. */
export const readSharedDiff = async (repo: string): Promise<DiffStub | null> => {
  const file = path.join(repo, await stubFolder(repo), SHARED_DIFF)
  const text = await readFile(file, 'utf8').catch(() => null)
  return text ? (JSON.parse(text) as DiffStub) : null
}

/** Opens a file's blame or history in a tab; rev null is the working tree. */
export const openBlameTab = (orca: OrcaWorkerApi, stub: BlameStub): Promise<boolean> => {
  checkPath(stub.path)
  if (stub.rev) assertRev(stub.rev)
  const what = stub.mode === 'history' ? 'history' : 'blame'
  const at = stub.rev ? ` ${stub.rev.slice(0, 8).replace(/[\\/:*?"<>|^~]/g, '_')}` : ''
  return openStub(
    orca,
    stub.repo,
    `${path.posix.basename(stub.path)} (${what}${at})`,
    BLAME_EXT,
    stub,
  )
}
