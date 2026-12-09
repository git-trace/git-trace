// The Conflicts dialog: every conflicted file with whole-file Accept Yours / Accept Theirs, Merge… to
// open the three-way merge editor in its own tab, and the step that finishes the operation.
import type { ConflictInfo } from '#src/modules/conflicts/conflicts.types.ts'
import type { Operation } from '#src/core/shared/git.types.ts'
import { $, closest, icon } from '../../../core/ui/dom.utils.ts'
import { esc, plural, splitPath } from '../../../core/ui/format.utils.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { ask, closePopups, toast, toastError } from '../../../core/ui/overlay.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { OP_TITLES } from '../../../core/ui/ui.constants.ts'
import { refreshAll } from '../../workspaces/ui/workspace.controller.ts'

let info: ConflictInfo | null = null
let openNow = false
let selected = new Set<string>()
let anchor: string | null = null

const modal = (): HTMLElement => $('#conflictsModal')
const opTitle = (op: Operation | null): string => (op ? OP_TITLES[op] : 'Conflicts')

const finishHtml = (op: Operation | null): string => {
  if (op === 'merge')
    return '<div class="p-conflicts_finish"><button type="button" class="c-btn is-primary" data-cf="finish:commitMerge">Commit merge</button></div>'
  if (!op) return ''
  return `<div class="p-conflicts_finish"><button type="button" class="c-btn is-primary" data-cf="finish:continue">Continue ${esc(OP_TITLES[op])}</button><button type="button" class="c-btn" data-cf="finish:skip">${
    op === 'am' ? 'Skip this patch' : 'Skip this commit'
  }</button></div>`
}

const render = (): void => {
  if (!info) return
  const { files } = info
  const rows = files
    .map((f, i) => {
      const { name, dir } = splitPath(f.path)
      const on = selected.has(f.path)
      return `<div class="p-conflicts_row${on ? ' is-selected' : ''}" data-i="${i}" role="option" aria-selected="${on}"><span class="c-file_name">${esc(name)}</span><span class="c-file_dir">${esc(dir)}</span><span class="p-conflicts_type">${esc(f.type)}</span></div>`
    })
    .join('')
  const body = files.length
    ? `<div class="p-conflicts_sides"><span><b>Yours</b> ${esc(info.oursLabel)}</span><span><b>Theirs</b> ${esc(info.theirsLabel)}</span></div>
       <div class="p-conflicts_main"><div class="p-conflicts_list" role="listbox" aria-multiselectable="true" tabindex="0">${rows}</div>
       <div class="p-conflicts_acts">
         <button type="button" class="c-btn" data-cf="ours">Accept Yours</button>
         <button type="button" class="c-btn" data-cf="theirs">Accept Theirs</button>
         <button type="button" class="c-btn is-primary" data-cf="merge">Merge…</button>
       </div></div>`
    : `<p class="p-conflicts_done">${icon('check')} All conflicts are resolved.</p>${finishHtml(info.op)}`
  const count = files.length ? ` · ${plural(files.length, 'conflicted file')}` : ''
  modal().innerHTML = `<div class="p-dialog p-conflicts" role="dialog" aria-modal="true" aria-label="Conflicts">
    <h3 class="p-dialog_title">${esc(opTitle(info.op))}${count}</h3>${body}
    <div class="p-dialog_buttons"><button type="button" class="c-btn" data-cf="close">Close</button></div></div>`
  modal().hidden = false
  modal().querySelector<HTMLElement>('.p-conflicts_list')?.focus()
}

const load = async (): Promise<ConflictInfo> => {
  info = await git('git.conflicts')
  return info
}

const close = (): void => {
  openNow = false
  modal().hidden = true
  modal().innerHTML = ''
}

const open = async (): Promise<void> => {
  closePopups()
  openNow = true
  selected = new Set()
  try {
    await load()
  } catch (err) {
    openNow = false
    return toastError('Could not read the conflicts', err)
  }
  if (info?.files[0]) selected.add(info.files[0].path)
  render()
}

/** Called on every status change while the dialog is open. */
const refresh = async (): Promise<void> => {
  if (!openNow) return
  const now = await load().catch(() => null)
  if (!now || !openNow) return
  for (const p of [...selected]) if (!now.files.some((f) => f.path === p)) selected.delete(p)
  if (!selected.size && now.files[0]) selected.add(now.files[0].path)
  render()
}

const selectRow = (i: number, e: MouseEvent): void => {
  const files = info?.files ?? []
  const path = files[i].path
  if (e.shiftKey && anchor !== null) {
    const a = files.findIndex((f) => f.path === anchor)
    const [lo, hi] = a < i ? [a, i] : [i, a]
    selected = new Set(files.slice(lo, hi + 1).map((f) => f.path))
  } else if (e.ctrlKey || e.metaKey) {
    if (!selected.delete(path)) selected.add(path)
    anchor = path
  } else {
    selected = new Set([path])
    anchor = path
  }
  render()
}

/** One conflicted file: a whole-file choice when it cannot be merged by lines, else the merge editor tab. */
const resolve = async (path: string): Promise<void> => {
  let data
  try {
    data = await git('git.conflict', { path })
  } catch (err) {
    return toastError('Could not read the conflict', err)
  }
  if (data.deleted === 'both') {
    const ok = await ask({
      title: `Resolve ${path}`,
      message: 'Both sides deleted this file. Keep it deleted to resolve the conflict.',
      ok: 'Keep Deleted',
    })
    if (ok) await tryAct('resolveSide', { paths: [path], side: 'ours' }, { quiet: true })
    return
  }
  if (data.whole) {
    const why = {
      binary: 'is binary or not UTF-8 text',
      large: 'is too large to merge here',
      structural: 'was deleted on one side',
    }[data.whole]
    const labels = info ?? (await load().catch(() => null))
    const r = await ask({
      title: `Resolve ${path}`,
      message: `This file ${why}. Keep one side for the whole file.`,
      choices: [
        { value: 'ours', label: 'Accept Yours', hint: labels?.oursLabel },
        { value: 'theirs', label: 'Accept Theirs', hint: labels?.theirsLabel },
      ],
      ok: 'Accept',
    })
    if (r)
      await tryAct(
        'resolveSide',
        { paths: [path], side: r.choice as 'ours' | 'theirs' },
        { quiet: true },
      )
    return
  }
  try {
    await git('merge.open', { path })
  } catch (err) {
    toastError('Could not open the merge editor', err)
  }
}

const acceptSelected = async (side: 'ours' | 'theirs'): Promise<void> => {
  const paths = [...selected]
  if (paths.length && (await tryAct('resolveSide', { paths, side }, { quiet: true })))
    toast(`Accepted ${side === 'ours' ? 'yours' : 'theirs'}`, paths.join('\n'))
}

/** Commits the merge, or continues or skips a stopped operation. */
const finish = async (
  what: 'commitMerge' | 'continue' | 'skip',
  op: Operation | null = info?.op ?? null,
): Promise<void> => {
  if (what === 'commitMerge') {
    if (await tryAct('commitMerge', {}, { success: 'Merge committed' })) close()
    return
  }
  if (!op) return
  try {
    await git('git.action', { op: what, what: op }, 120_000)
    toast(what === 'skip' ? 'Commit skipped' : `${OP_TITLES[op]} continued`)
  } catch (err) {
    // A rebase of several commits stops again at the next conflict: that is progress, not a failure.
    const now = await git('git.conflicts').catch(() => null)
    if (now?.op && now.files.length)
      toast('Stopped at the next conflict', `${plural(now.files.length, 'file')} to resolve`)
    else if (/nothing to commit|now empty|is empty|allow-empty/i.test(errorText(err)))
      toast(
        'Nothing left to commit',
        'The resolved commit has no changes. Use "Skip this commit" to drop it.',
        { kind: 'error' },
      )
    else toastError(`${OP_TITLES[op]} could not continue`, err)
  }
  close()
  state.lastOp = what
  void refreshAll()
}

const onClick = (e: MouseEvent): void => {
  const b = closest(e, '[data-cf]')
  if (b) {
    const a = b.dataset.cf as string
    if (a === 'close') close()
    else if (a === 'ours' || a === 'theirs') void acceptSelected(a)
    else if (a === 'merge') void resolve([...selected][0])
    else if (a.startsWith('finish:')) void finish(a.slice(7) as 'commitMerge' | 'continue' | 'skip')
    return
  }
  const row = closest(e, '.p-conflicts_row')
  if (row) selectRow(Number(row.dataset.i), e)
}

export const initConflictsDialog = (): void => {
  const el = modal()
  el.addEventListener('click', onClick)
  el.addEventListener('mousedown', (e) => {
    if (e.target === el) close()
  })
  el.addEventListener('dblclick', (e) => {
    const row = closest(e, '.p-conflicts_row')
    if (row && info) void resolve(info.files[Number(row.dataset.i)].path)
  })
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Enter' && closest(e, '.p-conflicts_list') && selected.size) {
      e.preventDefault()
      void resolve([...selected][0])
    }
  })
}

export const conflictsDialog = {
  open,
  close,
  refresh,
  resolve,
  finish,
  isOpen: (): boolean => openNow,
}
