// The branch tree beside the log: HEAD, local branches with folders and favourites, remotes and tags.
// Click filters the log, double click checks out, the context menu has the branch operations.
import type { LocalBranch, RemoteBranch, Tag } from '#src/modules/branches/branches.types.ts'
import {
  checkout,
  deleteBranch,
  deleteTag,
  mergeRef,
  newBranch,
  pull,
  push,
  rebaseOnto,
  renameBranch,
} from './branch-ops.service.ts'
import { type TreeRow, treeRows } from './branch-tree.utils.ts'
import { $, closest, icon } from '../../../core/ui/dom.utils.ts'
import { esc, plural } from '../../../core/ui/format.utils.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { fillBranchPicker } from '../../log/ui/log-filters.view.ts'
import { setRefFilter } from '../../log/ui/log.view.ts'
import { copyText, type MenuItem, showMenu } from '../../../core/ui/overlay.ts'
import { git, state } from '../../../shell/panel.store.ts'

let rows: TreeRow[] = []
const tree = (): HTMLElement => $('#branchTree')

const isFavorite = (name: string): boolean => {
  const list = state.favorites[state.repo ?? '']
  return list ? list.includes(name) : ['main', 'master'].includes(name)
}

const toggleFavorite = async (name: string): Promise<void> => {
  const key = state.repo ?? ''
  const list =
    state.favorites[key] ??
    ['main', 'master'].filter((n) => state.branches?.locals.some((l) => l.name === n))
  state.favorites[key] = list.includes(name) ? list.filter((n) => n !== name) : [...list, name]
  await orca.storage.set('favorites', state.favorites).catch(() => undefined)
  renderTree()
}

const trackHtml = (it: LocalBranch): string => {
  if (it.gone)
    return '<span class="c-track"><span class="is-gone" title="Upstream branch is gone">gone</span></span>'
  if (!it.ahead && !it.behind) return ''
  const tip = `${it.behind} incoming, ${it.ahead} outgoing (${esc(it.upstream ?? '')})`
  return `<span class="c-track" title="${tip}">${it.behind ? `<span class="is-in">↓${it.behind}</span>` : ''}${
    it.ahead ? `<span class="is-out">↑${it.ahead}</span>` : ''
  }</span>`
}

const iconHtml = (r: TreeRow): string => {
  if (r.kind === 'folder') return `<span class="c-tree_ico">${icon('folder')}</span>`
  if (r.kind === 'remoteRoot') return `<span class="c-tree_ico">${icon('cloud')}</span>`
  if (r.kind === 'tag') return `<span class="c-tree_ico">${icon('tag')}</span>`
  if (r.kind === 'head') return `<span class="c-tree_ico">${icon('head')}</span>`
  if (r.kind !== 'local' && r.kind !== 'remote') return ''
  const name = r.kind === 'local' ? (r.item as LocalBranch).name : (r.item as RemoteBranch).branch
  if (r.kind === 'local' && (r.item as LocalBranch).current)
    return `<span class="c-tree_ico is-current" title="Current branch">${icon('check')}</span>`
  if (isFavorite(name))
    return `<span class="c-tree_ico is-fav" title="Favorite">${icon('star')}</span>`
  return `<span class="c-tree_ico">${icon('branch')}</span>`
}

export const renderTree = (): void => {
  const q = $<HTMLInputElement>('#branchFilter').value
  rows = treeRows(state.branches, { query: q, collapsed: state.collapsed, isFavorite })
  tree().innerHTML = rows
    .map((r, i) => {
      const chev = `<span class="c-tree_chev">${r.folder ? icon('chevron') : ''}</span>`
      const cls = [
        'c-tree_node',
        r.folder ? 'is-folder' : '',
        r.open ? 'is-open' : '',
        r.kind === 'section' ? 'is-section' : '',
        state.branchSel === r.key ? 'is-selected' : '',
      ]
      const subject = (r.item as LocalBranch | undefined)?.subject
      const title = subject ? ` title="${esc(r.ref)}\n${esc(subject)}"` : ''
      const track = r.kind === 'local' ? trackHtml(r.item as LocalBranch) : ''
      return `<div class="${cls.join(' ')}" data-i="${i}" style="--depth:${r.depth}"${title}>${chev}${iconHtml(r)}<span class="c-tree_label">${esc(r.label)}</span>${track}</div>`
    })
    .join('')
}

/** Pull and Push carry the incoming and outgoing counts, and say where they go. */
const renderSync = (cur: LocalBranch | undefined, onBranch: boolean): void => {
  const up = cur?.upstream
  const set = (act: string, n: number, title: string, due: boolean): void => {
    const b = $(`[data-act="${act}"]`)
    b.title = title
    b.classList.toggle('is-due', due)
    $(`#${act}Count`).textContent = n ? String(n) : ''
  }
  const behind = up ? (cur?.behind ?? 0) : 0
  const ahead = up ? (cur?.ahead ?? 0) : 0
  set(
    'pull',
    behind,
    !up
      ? 'Pull (no upstream branch)'
      : behind
        ? `Pull ${plural(behind, 'commit')} from ${up}`
        : `Pull from ${up}: up to date`,
    behind > 0,
  )
  set(
    'push',
    ahead,
    !up
      ? onBranch
        ? 'Push and set an upstream branch…'
        : 'Push…'
      : ahead
        ? `Push ${plural(ahead, 'commit')} to ${up}…`
        : `Push to ${up}: nothing to push`,
    ahead > 0 || (!up && onBranch),
  )
}

/** Current branch beside the repository picker; "local" when it has no upstream. */
const renderBranchChip = (): void => {
  const b = state.branches
  const chip = $('#branchChip')
  chip.hidden = !b
  if (!b) return
  const cur = b.locals.find((l) => l.current)
  const name = b.head.branch ?? `detached ${b.head.sha?.slice(0, 8) ?? ''}`
  const track =
    !cur?.upstream && b.head.branch
      ? '<span class="is-none" title="No upstream branch; Push sets one">local</span>'
      : ''
  renderSync(cur, !!b.head.branch)
  chip.innerHTML = `${icon('branch')}<span class="c-chip_name">${esc(name)}</span>${track}`
  chip.title = cur?.upstream ? `${name} tracks ${cur.upstream}` : name
}

export const loadBranches = async (): Promise<void> => {
  const repo = state.repo
  const branches = await git('git.branches')
  if (repo !== state.repo) return
  state.branches = branches
  const sig = JSON.stringify(branches)
  if (sig === state.sig.branches) return
  state.sig.branches = sig
  fillBranchPicker()
  const scroll = tree().scrollTop
  renderTree()
  tree().scrollTop = scroll
  renderBranchChip()
}

const localMenu = (it: LocalBranch, cur: string): MenuItem[] => [
  { head: it.name },
  { label: 'Checkout', run: () => checkout(it.name), disabled: it.current },
  { label: `New Branch from '${it.name}'…`, run: () => newBranch(it.name) },
  {
    label: 'Show Commits Not in Current Branch',
    run: () => setRefFilter(`HEAD..${it.name}`),
    disabled: it.current,
  },
  '-',
  { label: `Merge '${it.name}' into '${cur}'`, run: () => mergeRef(it.name), disabled: it.current },
  {
    label: `Rebase '${cur}' onto '${it.name}'`,
    run: () => rebaseOnto(it.name),
    disabled: it.current,
  },
  '-',
  it.current
    ? {
        label: 'Update (Pull)',
        run: () => pull(),
        disabled: !it.upstream,
        why: 'No upstream branch: Push sets one',
      }
    : {
        label: 'Update (Fast-Forward)',
        run: () => tryAct('updateBranch', { branch: it.name }, { success: `Updated ${it.name}` }),
        disabled: !it.upstream,
        why: 'No upstream branch to update from',
      },
  { label: 'Push…', run: () => push(it.name) },
  '-',
  {
    label: isFavorite(it.name) ? 'Remove from Favorites' : 'Add to Favorites',
    run: () => toggleFavorite(it.name),
  },
  { label: 'Rename…', run: () => renameBranch(it.name) },
  { label: 'Copy Branch Name', run: () => copyText(it.name) },
  { label: 'Delete', danger: true, run: () => deleteBranch(it.name), disabled: it.current },
]

const remoteMenu = (it: RemoteBranch, cur: string): MenuItem[] => [
  { head: it.name },
  { label: 'Checkout', run: () => checkout(it.name, { remote: true }) },
  { label: `New Branch from '${it.name}'…`, run: () => newBranch(it.name, it.branch) },
  { label: 'Show Commits Not in Current Branch', run: () => setRefFilter(`HEAD..${it.name}`) },
  '-',
  { label: `Merge '${it.name}' into '${cur}'`, run: () => mergeRef(it.name) },
  { label: `Rebase '${cur}' onto '${it.name}'`, run: () => rebaseOnto(it.name) },
  '-',
  {
    label: isFavorite(it.branch) ? 'Remove from Favorites' : 'Add to Favorites',
    run: () => toggleFavorite(it.branch),
  },
  { label: 'Copy Branch Name', run: () => copyText(it.name) },
  { label: 'Delete Remote Branch', danger: true, run: () => deleteBranch(it.name, true) },
]

const tagMenu = (it: Tag, cur: string): MenuItem[] => [
  { head: `tag ${it.name}` },
  { label: 'Checkout Tag (Detached)', run: () => checkout(it.name, { detach: true }) },
  { label: `New Branch from '${it.name}'…`, run: () => newBranch(it.name) },
  { label: `Merge '${it.name}' into '${cur}'`, run: () => mergeRef(it.name) },
  '-',
  { label: 'Copy Tag Name', run: () => copyText(it.name) },
  { label: 'Delete Tag', danger: true, run: () => deleteTag(it.name) },
]

const rowAt = (e: Event): TreeRow | null => {
  const el = closest(e, '.c-tree_node')
  return el ? rows[Number(el.dataset.i)] : null
}

const select = (r: TreeRow): void => {
  state.branchSel = r.key
  renderTree()
}

export const initBranchTree = (): void => {
  tree().addEventListener('click', (e) => {
    const r = rowAt(e)
    if (!r) return
    if (r.folder) {
      if (!state.collapsed.delete(r.key)) state.collapsed.add(r.key)
      return renderTree()
    }
    select(r)
    if (r.ref) setRefFilter(r.ref)
    $('#logView').classList.remove('is-branches-open')
  })
  tree().addEventListener('dblclick', (e) => {
    const r = rowAt(e)
    if (r?.kind === 'local' && !(r.item as LocalBranch).current) void checkout(r.ref as string)
    if (r?.kind === 'remote') void checkout(r.ref as string, { remote: true })
  })
  tree().addEventListener('contextmenu', (e) => {
    const r = rowAt(e)
    if (!r || r.folder) return
    select(r)
    const cur = state.branches?.head.branch ?? 'HEAD'
    if (r.kind === 'local') showMenu(e, localMenu(r.item as LocalBranch, cur))
    else if (r.kind === 'remote') showMenu(e, remoteMenu(r.item as RemoteBranch, cur))
    else if (r.kind === 'tag') showMenu(e, tagMenu(r.item as Tag, cur))
    else if (r.kind === 'head')
      showMenu(e, [
        { label: 'New Branch…', run: () => newBranch('HEAD') },
        { label: 'Update (Pull)', run: () => pull() },
        { label: 'Push…', run: () => push() },
      ])
  })
  $('#branchFilter').addEventListener('input', renderTree)
}
