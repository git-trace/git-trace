// Parsers for git worktree list and merge-tree output.

export type WorktreeEntry = {
  path: string
  head: string
  branch: string | null
  bare: boolean
  prunable: boolean
}

/** `git worktree list --porcelain`: one block of "key value" lines per worktree. */
export const parseWorktreeList = (out: string): WorktreeEntry[] =>
  out
    .split(/\n\s*\n/)
    .map((block) => {
      const e: WorktreeEntry = { path: '', head: '', branch: null, bare: false, prunable: false }
      for (const line of block.split('\n')) {
        const sp = line.indexOf(' ')
        const key = sp < 0 ? line : line.slice(0, sp)
        const value = sp < 0 ? '' : line.slice(sp + 1)
        if (key === 'worktree') e.path = value
        else if (key === 'HEAD') e.head = value
        else if (key === 'branch') e.branch = value.replace(/^refs\/heads\//, '')
        else if (key === 'bare') e.bare = true
        else if (key === 'prunable') e.prunable = true
      }
      return e
    })
    .filter((e) => e.path)

/** `git merge-tree --write-tree --name-only --no-messages`: the tree id, then conflicted paths. */
export const parseMergeTreeNames = (out: string): string[] => {
  const names: string[] = []
  for (const line of out.split('\n').slice(1)) {
    if (!line) break
    if (!names.includes(line)) names.push(line)
  }
  return names
}
