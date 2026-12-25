// The branch tree of the log view: draws the rows, handles clicks and keeps the branch header fresh.
import type { LocalBranch, RemoteBranch, Tag } from '#src/modules/branches/branches.types.ts'
import { $, closest, icon } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { showMenu } from '../../../core/ui/overlay.ts'
import { setBranchesOpen } from '../../../shell/layout.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { fillBranchPicker } from '../../log/ui/log-filters.view.ts'
import { setRefFilter } from '../../log/ui/log.view.ts'
import { isFavorite } from './branch-favorites.service.ts'
import { renderBranchHeader } from './branch-header.view.ts'
import { headMenu, localBranchMenu, remoteBranchMenu, tagMenu } from './branch-menus.ts'
import { checkout } from './branch-ops.service.ts'
import { type TreeRow, treeRows } from './branch-tree.utils.ts'

/** The rows currently on screen; a click reads its row back through the data-i index. */
let shownRows: TreeRow[] = []

const treeEl = (): HTMLElement => $('#branchTree')

// Row markup -------------------------------------------------------------------------------------

const FIXED_ICONS = { folder: 'folder', remoteRoot: 'cloud', tag: 'tag', head: 'head' } as const

const iconSlot = (glyph: Parameters<typeof icon>[0], extra = '', title = ''): string => {
  const titleAttr = title ? ` title="${title}"` : ''
  return `<span class="c-tree_ico${extra}"${titleAttr}>${icon(glyph)}</span>`
}

const rowIcon = (row: TreeRow): string => {
  if (row.kind in FIXED_ICONS) return iconSlot(FIXED_ICONS[row.kind as keyof typeof FIXED_ICONS])
  if (row.kind !== 'local' && row.kind !== 'remote') return ''

  const isLocal = row.kind === 'local'
  const branch = row.item as LocalBranch & RemoteBranch
  if (isLocal && branch.current) return iconSlot('check', ' is-current', 'Current branch')
  return isFavorite(isLocal ? branch.name : branch.branch)
    ? iconSlot('star', ' is-fav', 'Favorite')
    : iconSlot('branch')
}

/** Incoming and outgoing counts of a local branch, or "gone" when its upstream was deleted. */
const trackBadge = (branch: LocalBranch): string => {
  if (branch.gone) {
    return '<span class="c-track"><span class="is-gone" title="Upstream branch is gone">gone</span></span>'
  }
  if (!branch.ahead && !branch.behind) return ''
  const incoming = branch.behind ? `<span class="is-in">↓${branch.behind}</span>` : ''
  const outgoing = branch.ahead ? `<span class="is-out">↑${branch.ahead}</span>` : ''
  const tip = `${branch.behind} incoming, ${branch.ahead} outgoing (${esc(branch.upstream ?? '')})`
  return `<span class="c-track" title="${tip}">${incoming}${outgoing}</span>`
}

const rowMarkup = (row: TreeRow, index: number): string => {
  const classes = ['c-tree_node']
  if (row.folder) classes.push('is-folder')
  if (row.open) classes.push('is-open')
  if (row.kind === 'section') classes.push('is-section')
  if (state.branchSel === row.key) classes.push('is-selected')

  const subject = (row.item as LocalBranch | undefined)?.subject
  const tooltip = subject ? ` title="${esc(row.ref)}\n${esc(subject)}"` : ''
  const chevron = `<span class="c-tree_chev">${row.folder ? icon('chevron') : ''}</span>`
  const badge = row.kind === 'local' ? trackBadge(row.item as LocalBranch) : ''
  const label = `<span class="c-tree_label">${esc(row.label)}</span>`

  return `<div class="${classes.join(' ')}" data-i="${index}" style="--depth:${row.depth}"${tooltip}>${chevron}${rowIcon(row)}${label}${badge}</div>`
}

export const renderTree = (): void => {
  const query = $<HTMLInputElement>('#branchFilter').value
  shownRows = treeRows(state.branches, { query, collapsed: state.collapsed, isFavorite })
  treeEl().innerHTML = shownRows.map(rowMarkup).join('')
}

// Loading ----------------------------------------------------------------------------------------

/**
 * Draws the branches wherever they are listed: the picker above the log, the tree and the chip. With
 * none read yet, as after a move to another repository, those of the previous one are gone.
 */
export const drawBranches = (): void => {
  fillBranchPicker()
  renderTree()
  renderBranchHeader()
}

export const loadBranches = async (): Promise<void> => {
  const requestedFor = state.repo
  const fresh = await git('git.branches')
  // The user switched repository while this request was in flight.
  if (requestedFor !== state.repo) return
  state.branches = fresh

  const signature = JSON.stringify(fresh)
  if (signature === state.sig.branches) return
  state.sig.branches = signature

  const keepScroll = treeEl().scrollTop
  drawBranches()
  treeEl().scrollTop = keepScroll
}

// Interaction ------------------------------------------------------------------------------------

const rowOf = (ev: Event): TreeRow | null => {
  const node = closest(ev, '.c-tree_node')
  return node ? shownRows[Number(node.dataset.i)] : null
}

const selectRow = (row: TreeRow): void => {
  state.branchSel = row.key
  renderTree()
}

const onRowClick = (ev: MouseEvent): void => {
  const row = rowOf(ev)
  if (!row) return
  if (row.folder) {
    // Folders and sections toggle; the set holds the keys that are collapsed.
    if (state.collapsed.has(row.key)) state.collapsed.delete(row.key)
    else state.collapsed.add(row.key)
    renderTree()
    return
  }
  selectRow(row)
  if (row.ref) setRefFilter(row.ref)
  setBranchesOpen(false)
}

const onRowDoubleClick = (ev: MouseEvent): void => {
  const row = rowOf(ev)
  if (!row?.ref) return
  if (row.kind === 'local' && !(row.item as LocalBranch).current) void checkout(row.ref)
  else if (row.kind === 'remote') void checkout(row.ref, { remote: true })
}

const onRowContextMenu = (ev: MouseEvent): void => {
  const row = rowOf(ev)
  if (!row || row.folder) return
  selectRow(row)
  const ctx = { head: state.branches?.head.branch ?? 'HEAD', repaint: renderTree }
  switch (row.kind) {
    case 'local':
      showMenu(ev, localBranchMenu(row.item as LocalBranch, ctx))
      break
    case 'remote':
      showMenu(ev, remoteBranchMenu(row.item as RemoteBranch, ctx))
      break
    case 'tag':
      showMenu(ev, tagMenu(row.item as Tag, ctx))
      break
    case 'head':
      showMenu(ev, headMenu())
      break
  }
}

export const initBranchTree = (): void => {
  const tree = treeEl()
  tree.addEventListener('click', onRowClick)
  tree.addEventListener('dblclick', onRowDoubleClick)
  tree.addEventListener('contextmenu', onRowContextMenu)
  $('#branchFilter').addEventListener('input', renderTree)
}
