// The project and worktree switcher (Ctrl/Cmd+K): Orca's workspaces grouped by Git project, searchable,
// Enter shows a workspace's Git here, Shift+Enter also opens it in Orca.
import type { WorkspaceEntry } from '#src/modules/workspaces/workspaces.types.ts'
import { $, $$, closest, icon, writePref } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { closePopups, onClosePopups } from '../../../core/ui/overlay.ts'
import { currentWorkspace, state } from '../../../shell/panel.store.ts'
import { PREF_KEYS } from '../../../core/ui/ui.constants.ts'
import { pickWorkspace, scheduleWorkspaces } from './workspace.controller.ts'

let items: WorkspaceEntry[] = []
let active = 0
const pop = (): HTMLElement => $('#switcherPop')
const filter = (): HTMLInputElement => $('#switcherFilter')
const isOpen = (): boolean => !pop().hidden

/** The toolbar button: project, and the worktree when it has its own name. */
export const renderSwitcher = (): void => {
  const w = currentWorkspace()
  const btn = $('#switcher')
  $('.c-switch_proj', btn).textContent = w?.project ?? (w ? w.name : 'Choose a repository')
  const wt = $('.c-switch_wt', btn)
  wt.textContent = w?.name ?? ''
  wt.hidden = !w || w.name === w.project
  btn.title = w
    ? `${w.project ?? ''} / ${w.name}\n${w.path}\nSwitch project or worktree (Ctrl/Cmd+K)`
    : 'Switch project or worktree (Ctrl/Cmd+K)'
  if (isOpen()) renderList()
}

const groups = (): [string, WorkspaceEntry[]][] => {
  const q = filter().value.trim().toLowerCase()
  const map = new Map<string, WorkspaceEntry[]>()
  for (const w of state.workspaces) {
    const project = w.project ?? 'Not a Git repository'
    const hay = `${project} ${w.name} ${w.branch ?? ''}`.toLowerCase()
    if (q && !q.split(/\s+/).every((t) => hay.includes(t))) continue
    map.set(project, [...(map.get(project) ?? []), w])
  }
  const cur = currentWorkspace()?.project
  const rank = (p: string, l: WorkspaceEntry[]): number =>
    p === cur ? 0 : l.some((w) => w.git) ? 1 : 2
  return [...map.entries()]
    .map(([p, l]): [string, WorkspaceEntry[]] => [
      p,
      l.sort(
        (a, b) =>
          Number(b.main) - Number(a.main) ||
          a.name.localeCompare(b.name, undefined, { numeric: true }),
      ),
    ])
    .sort((a, b) => rank(a[0], a[1]) - rank(b[0], b[1]) || a[0].localeCompare(b[0]))
}

const itemHtml = (w: WorkspaceEntry, i: number): string => {
  const current = w.path === state.repo
  const focused = w.id === state.focusedId
  const branch =
    w.branch && w.branch !== w.name
      ? `<span class="c-sw_branch">${icon('branch')}${esc(w.branch)}</span>`
      : ''
  const cls = ['c-sw_item', current ? 'is-current' : '', w.git ? '' : 'is-disabled'].join(' ')
  return (
    `<div class="${cls}" role="option" aria-selected="${current}" data-i="${i}" title="${esc(w.path)}">` +
    `<span class="c-sw_ico">${icon(w.main ? 'folder' : 'branch')}</span><span class="c-sw_name">${esc(w.name)}</span>${branch}` +
    (focused ? '<span class="c-sw_here" title="Open in Orca now">in Orca</span>' : '') +
    `<span class="l-spacer"></span>${current ? `<span class="c-sw_tick">${icon('check')}</span>` : ''}` +
    (w.git && !focused
      ? `<button class="c-icon_btn c-sw_go" data-open="${i}" title="Open this workspace in Orca" aria-label="Open in Orca">${icon('open')}</button>`
      : '') +
    '</div>'
  )
}

const mark = (): void => {
  for (const el of $$('.c-sw_item.is-active', pop())) el.classList.remove('is-active')
  const el = pop().querySelector<HTMLElement>(`.c-sw_item[data-i="${active}"]`)
  el?.classList.add('is-active')
  el?.scrollIntoView({ block: 'nearest' })
}

const renderList = (): void => {
  items = []
  const html: string[] = []
  for (const [project, list] of groups()) {
    html.push(
      `<div class="c-sw_group"><span>${esc(project)}</span><span class="c-group_n">${list.length}</span></div>`,
    )
    for (const w of list) html.push(itemHtml(w, items.push(w) - 1))
  }
  $('#switcherList').innerHTML =
    html.join('') ||
    '<div class="c-empty"><strong>No match</strong>Try a project, worktree or branch name.</div>'
  const cur = items.findIndex((w) => w.path === state.repo)
  active = Math.max(0, filter().value ? items.findIndex((w) => w.git) : cur)
  mark()
}

const open = (): void => {
  closePopups()
  const r = $('#switcher').getBoundingClientRect()
  pop().style.left = `${Math.max(6, r.left)}px`
  pop().style.top = `${r.bottom + 4}px`
  pop().hidden = false
  $('#switcher').setAttribute('aria-expanded', 'true')
  filter().value = ''
  renderList()
  filter().focus()
  // New worktrees may exist since the panel loaded.
  scheduleWorkspaces()
}

const close = (): void => {
  pop().hidden = true
  $('#switcher').setAttribute('aria-expanded', 'false')
}

export const toggleSwitcher = (): void => (isOpen() ? close() : open())
export const openSwitcher = (): void => {
  if (!isOpen()) open()
}

const pick = (w: WorkspaceEntry | undefined, openInOrca = false): void => {
  if (!w?.git) return
  close()
  void pickWorkspace(w, openInOrca)
}

const onKey = (e: KeyboardEvent): void => {
  const n = items.length
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const step = e.key === 'ArrowDown' ? 1 : -1
    for (let k = 1; k <= n; k++) {
      const i = (((active + step * k) % n) + n) % n
      if (items[i].git) {
        active = i
        break
      }
    }
    mark()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    pick(items[active], e.shiftKey)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    close()
    $('#switcher').focus()
  }
}

export const initSwitcher = (): void => {
  const follow = $<HTMLInputElement>('#followFocus')
  follow.checked = state.follow
  follow.addEventListener('change', () => {
    state.follow = follow.checked
    writePref(PREF_KEYS.follow, state.follow)
    const f = state.workspaces.find((w) => w.id === state.focusedId && w.git)
    if (state.follow && f && f.path !== state.repo) void pickWorkspace(f)
  })
  $('#switcher').addEventListener('click', toggleSwitcher)
  filter().addEventListener('input', renderList)
  filter().addEventListener('keydown', onKey)
  $('#switcherList').addEventListener('click', (e) => {
    const go = closest(e, '[data-open]')
    if (go) {
      e.stopPropagation()
      return pick(items[Number(go.dataset.open)], true)
    }
    const item = closest(e, '.c-sw_item')
    if (item) pick(items[Number(item.dataset.i)])
  })
  $('#switcherList').addEventListener('mousemove', (e) => {
    const item = closest(e, '.c-sw_item:not(.is-disabled)')
    if (item && Number(item.dataset.i) !== active) {
      active = Number(item.dataset.i)
      mark()
    }
  })
  document.addEventListener(
    'mousedown',
    (e) => {
      const t = e.target as Node
      if (isOpen() && !pop().contains(t) && !$('#switcher').contains(t)) close()
    },
    true,
  )
  onClosePopups(close)
}
