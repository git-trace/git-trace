// Flattens branches and tags into the rows of the branch tree: sections, "/" folders, then leaves.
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
type Folder<T> = { folders: Map<string, Folder<T>>; leaves: { item: T; label: string }[] }

const groupByFolder = <T>(items: T[], nameOf: (t: T) => string): Folder<T> => {
  const root: Folder<T> = { folders: new Map(), leaves: [] }
  for (const item of items) {
    const parts = nameOf(item).split('/')
    let node = root
    for (const part of parts.slice(0, -1)) {
      if (!node.folders.has(part)) node.folders.set(part, { folders: new Map(), leaves: [] })
      node = node.folders.get(part) as Folder<T>
    }
    node.leaves.push({ item, label: parts[parts.length - 1] })
  }
  return root
}

export type TreeOptions = {
  query: string
  collapsed: Set<string>
  isFavorite: (name: string) => boolean
}

export const treeRows = (b: Branches | null, o: TreeOptions): TreeRow[] => {
  if (!b) return []
  const q = o.query.trim().toLowerCase()
  const match = (name: string): boolean => !q || name.toLowerCase().includes(q)
  const isOpen = (key: string): boolean => (q ? true : !o.collapsed.has(key))
  const rows: TreeRow[] = []

  const pushFolder = <T extends LocalBranch | RemoteBranch>(
    tree: Folder<T>,
    prefix: string,
    depth: number,
    kind: 'local' | 'remote',
  ): void => {
    for (const [name, sub] of [...tree.folders.entries()].sort((a, c) =>
      a[0].localeCompare(c[0]),
    )) {
      const key = `${prefix}/${name}`
      const open = isOpen(key)
      rows.push({ key, depth, kind: 'folder', label: name, open, folder: true })
      if (open) pushFolder(sub, key, depth + 1, kind)
    }
    const leaves = [...tree.leaves].sort((a, c) =>
      a.label.localeCompare(c.label, undefined, { numeric: true }),
    )
    for (const { item, label } of leaves)
      rows.push({ key: `${kind}:${item.name}`, depth, kind, label, ref: item.name, item })
  }

  const headLabel = b.head.branch
    ? 'HEAD (Current Branch)'
    : `HEAD (detached at ${b.head.sha?.slice(0, 8) ?? '?'})`
  if (match('head'))
    rows.push({ key: 'head', depth: 0, kind: 'head', label: headLabel, ref: 'HEAD' })

  // Local: the current branch and favourites first, then folders, then the rest.
  const locals = b.locals.filter((l) => match(l.name))
  if (locals.length || !q) {
    const open = isOpen('local')
    rows.push({ key: 'local', depth: 0, kind: 'section', label: 'Local', open, folder: true })
    if (open) {
      const pinned = locals
        .filter((l) => l.current || o.isFavorite(l.name))
        .sort((a, c) => Number(c.current) - Number(a.current) || a.name.localeCompare(c.name))
      for (const l of pinned)
        rows.push({
          key: `local:${l.name}`,
          depth: 1,
          kind: 'local',
          label: l.name,
          ref: l.name,
          item: l,
        })
      pushFolder(
        groupByFolder(
          locals.filter((l) => !l.current && !o.isFavorite(l.name)),
          (l) => l.name,
        ),
        'local',
        1,
        'local',
      )
    }
  }

  // Remote: one folder per remote, favourites first.
  const remotes = b.remotes.filter((r) => match(r.name))
  if (remotes.length || (!q && b.remotesList.length)) {
    const open = isOpen('remote')
    rows.push({ key: 'remote', depth: 0, kind: 'section', label: 'Remote', open, folder: true })
    if (open) {
      for (const remote of new Set([...b.remotesList, ...remotes.map((r) => r.remote)])) {
        const key = `remote/${remote}`
        const ropen = isOpen(key)
        rows.push({ key, depth: 1, kind: 'remoteRoot', label: remote, open: ropen, folder: true })
        if (!ropen) continue
        const mine = remotes.filter((r) => r.remote === remote)
        for (const r of mine.filter((r) => o.isFavorite(r.branch)))
          rows.push({
            key: `remote:${r.name}`,
            depth: 2,
            kind: 'remote',
            label: r.branch,
            ref: r.name,
            item: r,
          })
        pushFolder(
          groupByFolder(
            mine.filter((r) => !o.isFavorite(r.branch)),
            (r) => r.branch,
          ),
          key,
          2,
          'remote',
        )
      }
    }
  }

  const tags = b.tags.filter((t) => match(t.name))
  if (tags.length) {
    const open = isOpen('tags')
    rows.push({
      key: 'tags',
      depth: 0,
      kind: 'section',
      label: `Tags (${tags.length})`,
      open,
      folder: true,
    })
    if (open) {
      const sorted = [...tags].sort(
        (a, c) => c.date - a.date || c.name.localeCompare(a.name, undefined, { numeric: true }),
      )
      for (const t of sorted)
        rows.push({
          key: `tag:${t.name}`,
          depth: 1,
          kind: 'tag',
          label: t.name,
          ref: t.name,
          item: t,
        })
    }
  }
  return rows
}
