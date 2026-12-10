// The project and worktree switcher (Ctrl/Cmd+K): Orca's workspaces grouped by Git project and
// searchable. Enter shows a workspace's Git here; Shift+Enter also opens it in Orca.
import type { WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { HOST_NAME } from '../../../core/shared/host-name.ts'
import { $, $$, closest, icon, writePref } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { closePopups, onClosePopups } from '../../../core/ui/overlay.ts'
import { PREF_KEYS } from '../../../core/ui/ui.constants.ts'
import { currentWorkspace, state } from '../../../shell/panel.store.ts'
import { groupWorkspaces, stepToPickable } from './switcher-groups.utils.ts'
import { pickWorkspace, scheduleWorkspaces as rereadWorkspaces } from './workspace.controller.ts'

/** Entries as listed on screen, in order: a row's `data-i` is its index here. */
let listed: WorkspaceEntry[] = []
let highlighted = 0

const popup = (): HTMLElement => $('#switcherPop')
const searchBox = (): HTMLInputElement => $('#switcherFilter')
const toolbarButton = (): HTMLElement => $('#switcher')
const isShown = (): boolean => !popup().hidden
/** The workspace Orca has focused, when it is a Git one. */
const focusedGitWorkspace = (): WorkspaceEntry | undefined =>
  state.workspaces.find((w) => w.git && w.id === state.focusedId)

const NO_MATCH_HTML =
  '<div class="c-empty">' +
  '<strong>No match</strong>' +
  'Try a project, worktree or branch name.' +
  '</div>'

const BUTTON_HINT = 'Switch project or worktree (Ctrl/Cmd+K)'

/** The toolbar button shows the project, plus the worktree when it has a name of its own. */
export const renderSwitcher = (): void => {
  const current = currentWorkspace()
  const button = toolbarButton()
  $('.c-switch_proj', button).textContent =
    current?.project ?? current?.name ?? 'Choose a repository'
  const worktree = $('.c-switch_wt', button)
  worktree.textContent = current?.name ?? ''
  worktree.hidden = !current || current.name === current.project
  button.title = current
    ? [`${current.project ?? ''} / ${current.name}`, current.path, BUTTON_HINT].join('\n')
    : BUTTON_HINT
  if (isShown()) renderList()
}

const tag = (name: string, cls: string, inner = '', attrs = ''): string =>
  `<${name} class="${cls}"${attrs}>${inner}</${name}>`

const rowHtml = (w: WorkspaceEntry, index: number): string => {
  const isCurrent = w.path === state.repo
  const inOrca = w.id === state.focusedId
  const classes = ['c-sw_item', isCurrent && 'is-current', !w.git && 'is-disabled'].filter(Boolean)
  const cells = [
    tag('span', 'c-sw_ico', icon(w.main ? 'folder' : 'branch')),
    tag('span', 'c-sw_name', esc(w.name)),
  ]
  if (w.branch && w.branch !== w.name)
    cells.push(tag('span', 'c-sw_branch', icon('branch') + esc(w.branch)))
  if (inOrca)
    cells.push(tag('span', 'c-sw_here', `in ${HOST_NAME}`, ` title="Open in ${HOST_NAME} now"`))
  cells.push(tag('span', 'l-spacer'))
  if (isCurrent) cells.push(tag('span', 'c-sw_tick', icon('check')))
  if (w.git && !inOrca) {
    const attrs = ` data-open="${index}" title="Open this workspace in ${HOST_NAME}" aria-label="Open in ${HOST_NAME}"`
    cells.push(tag('button', 'c-icon_btn c-sw_go', icon('open'), attrs))
  }
  const rowAttrs = ` role="option" aria-selected="${isCurrent}" data-i="${index}" title="${esc(w.path)}"`
  return tag('div', classes.join(' '), cells.join(''), rowAttrs)
}

const highlightRow = (): void => {
  for (const row of $$('.c-sw_item.is-active', popup())) row.classList.remove('is-active')
  const row = popup().querySelector<HTMLElement>(`.c-sw_item[data-i="${highlighted}"]`)
  row?.classList.add('is-active')
  row?.scrollIntoView({ block: 'nearest' })
}

const renderList = (): void => {
  const query = searchBox().value
  const markup: string[] = []
  listed = []
  for (const group of groupWorkspaces(state.workspaces, query, currentWorkspace()?.project)) {
    const count = tag('span', 'c-group_n', String(group.members.length))
    markup.push(tag('div', 'c-sw_group', `<span>${esc(group.project)}</span>${count}`))
    for (const w of group.members) {
      listed.push(w)
      markup.push(rowHtml(w, listed.length - 1))
    }
  }
  $('#switcherList').innerHTML = markup.join('') || NO_MATCH_HTML
  const shownAt = listed.findIndex((w) => w.path === state.repo)
  highlighted = Math.max(0, query ? listed.findIndex((w) => w.git) : shownAt)
  highlightRow()
}

const openPopup = (): void => {
  closePopups()
  const anchor = toolbarButton().getBoundingClientRect()
  Object.assign(popup().style, {
    left: `${Math.max(6, anchor.left)}px`,
    top: `${anchor.bottom + 4}px`,
  })
  popup().hidden = false
  toolbarButton().setAttribute('aria-expanded', 'true')
  searchBox().value = ''
  renderList()
  searchBox().focus()
  // Worktrees may have been added since the panel loaded.
  rereadWorkspaces()
}

const closePopup = (): void => {
  popup().hidden = true
  toolbarButton().setAttribute('aria-expanded', 'false')
}

export const toggleSwitcher = (): void => (isShown() ? closePopup() : openPopup())

export const openSwitcher = (): void => {
  if (!isShown()) openPopup()
}

const choose = (w: WorkspaceEntry | undefined, alsoInOrca = false): void => {
  if (!w?.git) return
  closePopup()
  void pickWorkspace(w, alsoInOrca)
}

const onSearchKey = (e: KeyboardEvent): void => {
  switch (e.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      e.preventDefault()
      const landed = stepToPickable(listed, highlighted, e.key === 'ArrowDown' ? 1 : -1)
      if (landed !== null) highlighted = landed
      highlightRow()
      break
    }
    case 'Enter':
      e.preventDefault()
      choose(listed[highlighted], e.shiftKey)
      break
    case 'Escape':
      e.preventDefault()
      closePopup()
      toolbarButton().focus()
      break
  }
}

const wireFollowToggle = (): void => {
  const toggle = $<HTMLInputElement>('#followFocus')
  toggle.checked = state.follow
  toggle.addEventListener('change', () => {
    state.follow = toggle.checked
    writePref(PREF_KEYS.follow, state.follow)
    const inOrca = focusedGitWorkspace()
    if (state.follow && inOrca && inOrca.path !== state.repo) void pickWorkspace(inOrca)
  })
}

/** A click on a row's open button also opens it in Orca; a click on the row only shows its Git. */
const onRowsClick = (e: MouseEvent): void => {
  const openBtn = closest(e, '[data-open]')
  if (openBtn) {
    e.stopPropagation()
    choose(listed[Number(openBtn.dataset.open)], true)
    return
  }
  const row = closest(e, '.c-sw_item')
  if (row) choose(listed[Number(row.dataset.i)])
}

/** Hovering moves the highlight, but never onto a row that cannot be picked. */
const onRowsHover = (e: MouseEvent): void => {
  const row = closest(e, '.c-sw_item:not(.is-disabled)')
  const hovered = row ? Number(row.dataset.i) : highlighted
  if (hovered === highlighted) return
  highlighted = hovered
  highlightRow()
}

const wireList = (): void => {
  const rows = $('#switcherList')
  rows.addEventListener('click', onRowsClick)
  rows.addEventListener('mousemove', onRowsHover)
}

const dismissOnOutsideClick = (e: MouseEvent): void => {
  const target = e.target as Node
  const inside = popup().contains(target) || toolbarButton().contains(target)
  if (isShown() && !inside) closePopup()
}

export const initSwitcher = (): void => {
  wireFollowToggle()
  wireList()
  toolbarButton().addEventListener('click', toggleSwitcher)
  searchBox().addEventListener('input', renderList)
  searchBox().addEventListener('keydown', onSearchKey)
  // Capture phase, so a click that something else swallows still dismisses the popup.
  document.addEventListener('mousedown', dismissOnOutsideClick, true)
  onClosePopups(closePopup)
}
