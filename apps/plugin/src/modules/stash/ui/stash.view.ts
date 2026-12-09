// The Stashes group under the working-tree changes: newest first, with apply, pop, drop, a branch
// from a stash, and its diff in the diff pane.
import type { Stash } from '#src/modules/stash/stash.types.ts'
import { icon, writePref } from '../../../core/ui/dom.utils.ts'
import { diffMessage, showDiff, statsHtml } from '../../diff/ui/diff.view.ts'
import { esc, relativeTime } from '../../../core/ui/format.utils.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { ask, copyText, showMenu } from '../../../core/ui/overlay.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { PREF_KEYS } from '../../../core/ui/ui.constants.ts'

export const stashKey = (s: Stash): string => `stash:${s.sha}`

const shortMessage = (s: Stash): string =>
  s.message.replace(/^On [^:]+: /, '').replace(/^WIP on [^:]+: [0-9a-f]+ /, 'WIP: ') || s.ref

export const iconBtn = (name: Parameters<typeof icon>[0], title: string, attrs: string): string =>
  `<button class="c-icon_btn" title="${esc(title)}" aria-label="${esc(title)}" ${attrs}>${icon(name)}</button>`

/** The group header and rows; the header holds "Stash changes…" when there is something to stash. */
export const stashSectionHtml = (anyChanges: boolean): string => {
  const list = state.stashes
  if (!list.length && !anyChanges) return ''
  const open = state.stashesOpen
  const head = `<div class="c-group is-stash" data-a="toggleStashes" title="${open ? 'Collapse' : 'Expand'}"><span class="c-group_caret${open ? ' is-open' : ''}">${icon('chevron')}</span>Stashes<span class="c-group_n">${list.length || ''}</span><span class="l-spacer"></span>${
    anyChanges ? iconBtn('stash', 'Stash changes…', 'data-a="stashPush"') : ''
  }</div>`
  if (!open) return head
  const rows = list
    .map((s, k) => {
      const sel = state.changeSel === stashKey(s) ? ' is-selected' : ''
      const tip = `${s.ref}: ${s.message}\n${new Date(s.date * 1000).toLocaleString()}`
      const acts =
        iconBtn('check', 'Apply (keep the stash)', `data-a="stashApply" data-k="${k}"`) +
        iconBtn('trash', 'Drop…', `data-a="stashDrop" data-k="${k}"`)
      return `<div class="c-file is-stash${sel}" data-stash="${k}" title="${esc(tip)}"><span class="c-st">${icon('stash')}</span><span class="c-file_name">${esc(shortMessage(s))}</span><span class="c-file_dir">${esc(relativeTime(s.date * 1000))}</span><span class="c-file_acts">${acts}</span></div>`
    })
    .join('')
  return (
    head +
    (rows ||
      '<div class="c-muted c-stash_none">No stashes. Stash changes to set them aside and get back to a clean tree.</div>')
  )
}

export const stashPush = async (): Promise<void> => {
  const r = await ask({
    title: 'Stash changes',
    message:
      'Staged, unstaged and unversioned changes are set aside and the working tree is cleaned.',
    input: { placeholder: 'Message (optional)', optional: true },
    ok: 'Stash',
  })
  if (r) await tryAct('stash', r.value ? { message: r.value } : {}, { success: 'Changes stashed' })
}

export const stashDrop = async (s: Stash): Promise<void> => {
  const ok = await ask({
    title: `Drop ${s.ref}?`,
    message: `"${s.message}" will be deleted.`,
    ok: 'Drop',
    danger: true,
  })
  if (ok) await tryAct('stashDrop', { ref: s.ref }, { success: `Dropped ${s.ref}` })
}

const stashBranch = async (s: Stash): Promise<void> => {
  const r = await ask({
    title: 'New branch from stash',
    message: `Creates a branch at the commit ${s.ref} was made on, checks it out and applies the stash there.`,
    input: { placeholder: 'Branch name' },
    ok: 'Create',
  })
  if (r)
    await tryAct(
      'stashBranch',
      { ref: s.ref, name: r.value },
      { success: `Created ${r.value} from ${s.ref}` },
    )
}

export const stashApply = (s: Stash): Promise<boolean> =>
  tryAct('stashApply', { ref: s.ref }, { success: `Applied ${s.ref}` })

export const stashMenu = (e: MouseEvent, s: Stash): void =>
  showMenu(e, [
    { head: s.ref },
    { label: 'Apply', run: () => stashApply(s) },
    {
      label: 'Pop (apply and drop)',
      run: () => tryAct('stashPop', { ref: s.ref }, { success: `Popped ${s.ref}` }),
    },
    { label: 'New Branch from Stash…', run: () => stashBranch(s) },
    '-',
    { label: 'Copy Message', run: () => copyText(s.message) },
    { label: 'Drop…', danger: true, run: () => stashDrop(s) },
  ])

export const toggleStashes = (): void => {
  state.stashesOpen = !state.stashesOpen
  writePref(PREF_KEYS.stashesOpen, state.stashesOpen)
}

export const showStashDiff = async (pane: HTMLElement, s: Stash): Promise<void> => {
  const key = stashKey(s)
  pane.dataset.key = key
  pane.innerHTML = `<div class="c-pane_head"><span class="c-st">${icon('stash')}</span><span class="c-pane_title" title="${esc(s.message)}">${esc(shortMessage(s))}</span><span class="js-stats"></span><span class="c-muted">${esc(s.ref)}</span></div><div class="c-diff"></div>`
  const host = pane.querySelector<HTMLElement>('.c-diff') as HTMLElement
  diffMessage(host, 'Loading…')
  try {
    const res = await git('git.diff', { stash: s.ref })
    if (pane.dataset.key !== key) return
    const stats = pane.querySelector('.js-stats')
    if (stats) stats.innerHTML = statsHtml(showDiff(host, res, { files: true }))
  } catch (err) {
    diffMessage(host, errorText(err))
  }
}

export const loadStashes = async (): Promise<boolean> => {
  const repo = state.repo
  const list = await git('git.stashes')
  if (repo !== state.repo) return false
  const sig = JSON.stringify(list)
  if (sig === state.sig.stashes) return false
  state.sig.stashes = sig
  state.stashes = list
  return true
}
