// The address of a Git Trace tab. A tab opens on a git-trace: URI rather than on its stub file, so
// VS Code never shows the stub's folder (.git/git-trace, or .git-trace in a linked worktree): the
// Explorer neither lists nor reveals it and the breadcrumbs show only the tab's name. The URI's path
// is that name and its query the stub file's full path.
import path from 'node:path'

/** The path and query of a stub's URI: its file name, then the file itself. */
export const stubUriParts = (file: string): { path: string; query: string } => ({
  path: '/' + path.basename(file),
  query: file,
})

/**
 * The stub file a tab's URI query names, or null when it is not one Git Trace writes: an absolute,
 * normalized path ending in a tab extension, inside .git/git-trace or .git-trace (editor-stub.ts).
 */
export const stubFileOf = (query: string, exts: readonly string[]): string | null => {
  if (!path.isAbsolute(query) || path.normalize(query) !== query) return null
  if (!exts.some((ext) => query.endsWith(ext))) return null
  const dir = path.dirname(query)
  const folder = path.basename(dir)
  if (folder === '.git-trace') return query
  return folder === 'git-trace' && path.basename(path.dirname(dir)) === '.git' ? query : null
}
