// What git says about one folder of the window. Git answers with resolved paths, which may differ
// from the path the folder was opened by: a symbolic link, a mapped drive, another drive letter
// case, or a WSL share, where git runs inside the distribution and prints Linux paths.
import path from 'node:path'
import { hostPath, runGit } from '@plugin/core/worker/git-runner.ts'
import { parseWorktreeList } from '@plugin/modules/worktrees/worker/worktrees.parse.ts'
import type { FolderScan } from './workspace-rows.utils.ts'

const WORKTREES = ['worktree', 'list', '--porcelain']
/** The worktree's root, the folder's path inside it (empty at the root), the repository's data. */
const PLACE = ['rev-parse', '--show-toplevel', '--show-prefix', '--git-common-dir']

/** Builds the scan from git's answers; null stands for a command that failed. */
export const folderScan = (
  folder: string,
  list: string | null,
  place: string | null,
  platform: string = process.platform,
): FolderScan => {
  const paths = platform === 'win32' ? path.win32 : path.posix
  const toHost = (printed: string): string =>
    paths.normalize(hostPath(folder, printed.trim(), platform))
  const [top = '', prefix = '', data = ''] = (place ?? '').split('\n')
  const toplevel = top ? toHost(top) : null
  // For a submodule git lists its data folder as the main worktree. Its files are at the top level
  // when the folder is not in another worktree of the submodule, and unknown otherwise.
  const dataFolder = data ? toHost(data) : null
  const listed = parseWorktreeList(list ?? '').map((w) => ({ ...w, path: toHost(w.path) }))
  const isData = (w: { path: string; bare: boolean }) => !w.bare && w.path === dataFolder
  const elsewhere = listed.some((w) => w.path === toplevel)
  const worktrees = listed
    .filter((w) => !isData(w) || !elsewhere)
    .map((w) => (isData(w) && toplevel ? { ...w, path: toplevel } : w))
  return {
    folder,
    worktrees: list === null ? null : worktrees,
    toplevel,
    resolved: toplevel && paths.join(toplevel, prefix),
  }
}

export const scanFolder = async (folder: string): Promise<FolderScan> => {
  const ask = (args: string[]): Promise<string | null> => runGit(folder, args).catch(() => null)
  const [list, place] = await Promise.all([ask(WORKTREES), ask(PLACE)])
  return folderScan(folder, list, place)
}
