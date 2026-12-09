// Turns the branch data into the flat list of rows the branch tree draws: sections first, then
// the "/" folders inside them, then the branches and tags themselves.
import type {
  Branches,
  LocalBranch,
  RemoteBranch,
  Tag,
} from '#src/modules/branches/branches.types.ts'

export type TreeKind = 'head' | 'section' | 'folder' | 'remoteRoot' | 'local' | 'remote' | 'tag'
export type TreeRow = {
  key: string
  depth: number
  kind: TreeKind
  label: string
  ref?: string
  item?: LocalBranch | RemoteBranch | Tag
  open?: boolean
  folder?: boolean
}

export type TreeOptions = {
  query: string
  collapsed: Set<string>
  isFavorite: (name: string) => boolean
}

/** A directory of a name hierarchy: sub-directories by segment, and the names that end here. */
type Dir<T> = { subdirs: Map<string, Dir<T>>; entries: { item: T; label: string }[] }

const emptyDir = <T>(): Dir<T> => ({ subdirs: new Map(), entries: [] })

/** Files each item under the directory path given by the "/" segments of its name. */
const buildDirs = <T>(items: T[], nameOf: (item: T) => string): Dir<T> => {
  const top = emptyDir<T>()
  for (const entry of items) {
    const segments = nameOf(entry).split('/')
    const label = segments.pop() as string
    let dir = top
    for (const segment of segments) {
      let next = dir.subdirs.get(segment)
      if (!next) {
        next = emptyDir<T>()
        dir.subdirs.set(segment, next)
      }
      dir = next
    }
    dir.entries.push({ item: entry, label })
  }
  return top
}

type Walk = { opts: TreeOptions; filtering: boolean; rows: TreeRow[] }

const isOpen = (w: Walk, key: string): boolean => w.filtering || !w.opts.collapsed.has(key)

const leafRow = (
  kind: 'local' | 'remote' | 'tag',
  depth: number,
  label: string,
  item: LocalBranch | RemoteBranch | Tag,
): TreeRow => {
  const ref = item.name
  return { kind, depth, label, ref, item, key: `${kind}:${ref}` }
}

const folderRow = (key: string, depth: number, label: string, open: boolean): TreeRow => ({
  kind: 'folder',
  folder: true,
  key,
  depth,
  label,
  open,
})

const sectionRow = (key: string, label: string, open: boolean): TreeRow => ({
  key,
  depth: 0,
  kind: 'section',
  label,
  open,
  folder: true,
})

/** Emits the folders of `dir` (alphabetical, expanded ones recursively), then its leaves. */
const emitDir = <T extends LocalBranch | RemoteBranch>(
  w: Walk,
  dir: Dir<T>,
  keyPrefix: string,
  depth: number,
  kind: 'local' | 'remote',
): void => {
  const names = Array.from(dir.subdirs.keys()).sort((x, y) => x.localeCompare(y))
  for (const dirName of names) {
    const key = `${keyPrefix}/${dirName}`
    const open = isOpen(w, key)
    w.rows.push(folderRow(key, depth, dirName, open))
    if (open) emitDir(w, dir.subdirs.get(dirName) as Dir<T>, key, depth + 1, kind)
  }
  const byLabel = (x: { label: string }, y: { label: string }): number =>
    x.label.localeCompare(y.label, undefined, { numeric: true })
  for (const { item, label } of [...dir.entries].sort(byLabel)) {
    w.rows.push(leafRow(kind, depth, label, item))
  }
}

const headRow = (head: Branches['head']): TreeRow => ({
  key: 'head',
  depth: 0,
  kind: 'head',
  label: head.branch
    ? 'HEAD (Current Branch)'
    : `HEAD (detached at ${head.sha?.slice(0, 8) ?? '?'})`,
  ref: 'HEAD',
})

/** Local branches: the checked-out one and the favourites on top, the others grouped in folders. */
const emitLocals = (w: Walk, locals: LocalBranch[]): void => {
  if (locals.length === 0 && w.filtering) return
  const open = isOpen(w, 'local')
  w.rows.push(sectionRow('local', 'Local', open))
  if (!open) return

  const isPinned = (l: LocalBranch): boolean => l.current || w.opts.isFavorite(l.name)
  const onTop = locals
    .filter(isPinned)
    .sort((x, y) => Number(y.current) - Number(x.current) || x.name.localeCompare(y.name))
  for (const l of onTop) w.rows.push(leafRow('local', 1, l.name, l))

  emitDir(
    w,
    buildDirs(
      locals.filter((l) => !isPinned(l)),
      (l) => l.name,
    ),
    'local',
    1,
    'local',
  )
}

/** Remote branches: one expandable root per remote, favourites listed before the folders. */
const emitRemotes = (w: Walk, remotes: RemoteBranch[], configured: string[]): void => {
  if (remotes.length === 0 && (w.filtering || configured.length === 0)) return
  const open = isOpen(w, 'remote')
  w.rows.push(sectionRow('remote', 'Remote', open))
  if (!open) return

  const remoteIds = new Set([...configured, ...remotes.map((r) => r.remote)])
  for (const remote of remoteIds) {
    const rootKey = `remote/${remote}`
    const rootOpen = isOpen(w, rootKey)
    w.rows.push({
      key: rootKey,
      depth: 1,
      kind: 'remoteRoot',
      label: remote,
      open: rootOpen,
      folder: true,
    })
    if (!rootOpen) continue

    const own = remotes.filter((r) => r.remote === remote)
    const favourite = (r: RemoteBranch): boolean => w.opts.isFavorite(r.branch)
    for (const r of own.filter(favourite)) w.rows.push(leafRow('remote', 2, r.branch, r))
    emitDir(
      w,
      buildDirs(
        own.filter((r) => !favourite(r)),
        (r) => r.branch,
      ),
      rootKey,
      2,
      'remote',
    )
  }
}

/** Tags, newest first (ties broken by a natural, descending name order). */
const emitTags = (w: Walk, tags: Tag[]): void => {
  if (tags.length === 0) return
  const open = isOpen(w, 'tags')
  w.rows.push(sectionRow('tags', `Tags (${tags.length})`, open))
  if (!open) return
  const newestFirst = [...tags].sort(
    (x, y) => y.date - x.date || y.name.localeCompare(x.name, undefined, { numeric: true }),
  )
  for (const t of newestFirst) w.rows.push(leafRow('tag', 1, t.name, t))
}

export const treeRows = (data: Branches | null, opts: TreeOptions): TreeRow[] => {
  if (!data) return []
  const needle = opts.query.trim().toLowerCase()
  const matches = (name: string): boolean => needle === '' || name.toLowerCase().includes(needle)
  const walk: Walk = { opts, filtering: needle !== '', rows: [] }

  if (matches('head')) walk.rows.push(headRow(data.head))
  emitLocals(
    walk,
    data.locals.filter((l) => matches(l.name)),
  )
  emitRemotes(
    walk,
    data.remotes.filter((r) => matches(r.name)),
    data.remotesList,
  )
  emitTags(
    walk,
    data.tags.filter((t) => matches(t.name)),
  )
  return walk.rows
}
