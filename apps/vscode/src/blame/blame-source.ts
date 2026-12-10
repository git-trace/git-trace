// Blame for files open in VS Code: each folder's repository (asked once), git blame of the editor's
// text, and the result kept until that text changes or a repository does.
import path from 'node:path'
import type * as vscode from 'vscode'
import { hostPath, runGit } from '@plugin/core/worker/git-runner.ts'
import { readBlame } from '@plugin/modules/blame/worker/file-history.ts'
import type { FileBlame } from './inline-blame.utils.ts'

/** The worktree root holding a folder, or null outside Git (and inside .git itself). */
const findRepo = (dir: string): Promise<string | null> =>
  runGit(dir, ['rev-parse', '--show-toplevel']).then(
    (out) => path.normalize(hostPath(dir, out.trim())),
    () => null,
  )

export const createBlameSource = () => {
  const repos = new Map<string, Promise<string | null>>()
  const blames = new Map<string, { version: number; result: Promise<FileBlame | null> }>()

  const repoOf = (dir: string): Promise<string | null> => {
    const known = repos.get(dir)
    if (known) return known
    const found = findRepo(dir)
    repos.set(dir, found)
    return found
  }

  const read = async (doc: vscode.TextDocument): Promise<FileBlame | null> => {
    const repo = await repoOf(path.dirname(doc.uri.fsPath))
    if (!repo) return null
    const relative = path.relative(repo, doc.uri.fsPath)
    if (relative.startsWith('..') || path.isAbsolute(relative)) return null
    const file = relative.split(path.sep).join('/')
    // Unsaved text stands in for the file on disk, so line numbers match the editor. A saved file
    // is read from disk: git compares bytes, and the editor may have decoded another encoding.
    const contents = doc.isDirty ? doc.getText() : undefined
    const blame = await readBlame(repo, file, null, contents).catch(() => null)
    return blame && { repo, path: file, blame }
  }

  /** The blame of the document's current text; null for untracked or ignored files. */
  const get = (doc: vscode.TextDocument): Promise<FileBlame | null> => {
    const key = doc.uri.toString()
    const kept = blames.get(key)
    if (kept?.version === doc.version) return kept.result
    const result = read(doc)
    blames.set(key, { version: doc.version, result })
    return result
  }

  const forget = (doc: vscode.TextDocument): void => void blames.delete(doc.uri.toString())

  const clear = (): void => {
    blames.clear()
    repos.clear()
  }

  return { get, forget, clear }
}
