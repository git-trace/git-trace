// What git says about one folder of the window. Git answers with resolved paths, which may differ
// from the path the folder was opened by: a symbolic link, a mapped drive, another drive letter
// case, or a WSL share, where git runs inside the distribution and prints Linux paths.
import path from 'node:path'
import { hostPath, runGit } from '@plugin/core/worker/git-runner.ts'
import { parseWorktreeList } from '@plugin/modules/worktrees/worker/worktrees.parse.ts'
import type { FolderScan } from './workspace-rows.utils.ts'

const WORKTREES = ['worktree', 'list', '--porcelain']
/** Two lines: the worktree's root, then the folder's path inside it (empty at the root). */
const PLACE = ['rev-parse', '--show-toplevel', '--show-prefix']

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
  const [top = '', prefix = ''] = (place ?? '').split('\n')
  const toplevel = top ? toHost(top) : null
  return {
    folder,
    worktrees:
      list === null ? null : parseWorktreeList(list).map((w) => ({ ...w, path: toHost(w.path) })),
    toplevel,
    resolved: toplevel && paths.join(toplevel, prefix),
  }
}

export const scanFolder = async (folder: string): Promise<FolderScan> => {
  const ask = (args: string[]): Promise<string | null> => runGit(folder, args).catch(() => null)
  const [list, place] = await Promise.all([ask(WORKTREES), ask(PLACE)])
  return folderScan(folder, list, place)
}
