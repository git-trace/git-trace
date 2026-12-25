// Controller of the Conflicts dialog: lists every conflicted file with whole-file Accept Yours / Accept
// Theirs, opens the three-way merge editor tab for one file, and finishes the stopped operation.
import type { ConflictInfo } from '#src/modules/conflicts/conflicts.types.ts'
import type { Operation } from '#src/core/shared/git.types.ts'
import { mayCommit } from '../../../core/ui/before-commit.service.ts'
import { $, closest } from '../../../core/ui/dom.utils.ts'
import { plural } from '../../../core/ui/format.utils.ts'
import { act, tryAct } from '../../../core/ui/git-actions.service.ts'
import { ask, closePopups, toast, toastError } from '../../../core/ui/overlay.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { errorText, request } from '../../../core/ui/request.service.ts'
import { OP_TITLES } from '../../../core/ui/ui.constants.ts'
import { dialogHtml } from './conflicts-dialog.view.ts'

type Side = 'ours' | 'theirs'
type FinishStep = 'commitMerge' | 'continue' | 'skip'

const FINISH_PREFIX = 'finish:'

/** Why a file can only be settled as a whole, in the words of the dialog. */
const reasonText = (why: 'binary' | 'large' | 'structural'): string => {
  switch (why) {
    case 'binary':
      return 'is binary or not UTF-8 text'
    case 'large':
      return 'is too large to merge here'
    case 'structural':
      return 'was deleted on one side'
  }
}

const KEEP_DELETED = {
  prompt: 'Both sides deleted this file. Keep it deleted to resolve the conflict.',
  button: 'Keep Deleted',
}

const EMPTY_COMMIT = {
  heading: 'Nothing left to commit',
  advice: 'The resolved commit has no changes. Use "Skip this commit" to drop it.',
}

const dialog = {
  info: null as ConflictInfo | null,
  shown: false,
  selected: new Set<string>(),
  anchor: null as string | null,
}

const host = (): HTMLElement => $('#conflictsModal')

const paint = (): void => {
  if (!dialog.info) return
  const box = host()
  box.innerHTML = dialogHtml(dialog.info, dialog.selected)
  box.hidden = false
  box.querySelector<HTMLElement>('.p-conflicts_list')?.focus()
}

/** Reads the conflicts of the repository on show; null when the panel moved on to another meanwhile. */
const fetchInfo = async (): Promise<ConflictInfo | null> => {
  const { repo } = state
  const info = await git('git.conflicts')
  if (repo !== state.repo) return null
  dialog.info = info
  return info
}

const close = (): void => {
  dialog.shown = false
  dialog.info = null
  dialog.selected = new Set()
  host().hidden = true
  host().innerHTML = ''
}

const open = async (): Promise<void> => {
  closePopups()
  dialog.shown = true
  dialog.selected = new Set()
  const { repo } = state
  try {
    if (!(await fetchInfo())) return
  } catch (err) {
    if (repo !== state.repo) return
    dialog.shown = false
    return toastError('Could not read the conflicts', err)
  }
  const first = dialog.info?.files[0]
  if (first) dialog.selected.add(first.path)
  paint()
}

/** Re-reads the conflicts on every status change while the dialog is open. */
const refresh = async (): Promise<void> => {
  if (!dialog.shown) return
  const latest = await fetchInfo().catch(() => null)
  if (!latest || !dialog.shown) return
  const stillThere = new Set(latest.files.map((f) => f.path))
  dialog.selected = new Set([...dialog.selected].filter((p) => stillThere.has(p)))
  if (!dialog.selected.size && latest.files[0]) dialog.selected.add(latest.files[0].path)
  paint()
}

/** Click on a row: plain selects it, Ctrl/Cmd toggles it, Shift extends from the anchor. */
const selectRow = (index: number, e: MouseEvent): void => {
  const files = dialog.info?.files ?? []
  const path = files[index].path
  const anchorAt = dialog.anchor === null ? -1 : files.findIndex((f) => f.path === dialog.anchor)
  if (e.shiftKey && anchorAt >= 0) {
    const span = files.slice(Math.min(anchorAt, index), Math.max(anchorAt, index) + 1)
    dialog.selected = new Set(span.map((f) => f.path))
    paint()
    return
  }
  if (e.ctrlKey || e.metaKey) {
    if (dialog.selected.has(path)) dialog.selected.delete(path)
    else dialog.selected.add(path)
  } else {
    dialog.selected = new Set([path])
  }
  dialog.anchor = path
  paint()
}

const acceptWholeFile = (path: string, side: Side) =>
  tryAct('resolveSide', { paths: [path], side }, { quiet: true })

const titleOf = (path: string): string => 'Resolve ' + path

const settleBothDeleted = async (path: string): Promise<void> => {
  const keep = await ask({
    title: titleOf(path),
    message: KEEP_DELETED.prompt,
    ok: KEEP_DELETED.button,
  })
  if (keep) await acceptWholeFile(path, 'ours')
}

/** Asks which side to keep for a file that cannot be merged line by line. */
const settleWholeFile = async (
  path: string,
  why: Parameters<typeof reasonText>[0],
): Promise<void> => {
  const { repo } = state
  const labels = dialog.info ?? (await fetchInfo().catch(() => null))
  if (repo !== state.repo) return
  const sides: [Side, string, string | undefined][] = [
    ['ours', 'Accept Yours', labels?.oursLabel],
    ['theirs', 'Accept Theirs', labels?.theirsLabel],
  ]
  const answer = await ask({
    title: titleOf(path),
    message: `This file ${reasonText(why)}. Keep one side for the whole file.`,
    choices: sides.map(([value, label, hint]) => ({ value, label, hint })),
    ok: 'Accept',
  })
  if (answer) await acceptWholeFile(path, answer.choice as Side)
}

/** One conflicted file: a whole-file choice when lines cannot be merged, else the merge editor tab. */
const resolve = async (path: string): Promise<void> => {
  const { repo } = state
  let data
  try {
    data = await git('git.conflict', { path })
  } catch (err) {
    return toastError('Could not read the conflict', err)
  }
  if (repo !== state.repo) return
  if (data.deleted === 'both') return settleBothDeleted(path)
  if (data.whole) return settleWholeFile(path, data.whole)
  try {
    await git('merge.open', { path })
  } catch (err) {
    toastError('Could not open the merge editor', err)
  }
}

const acceptSelected = async (side: Side): Promise<void> => {
  const chosen = [...dialog.selected]
  if (chosen.length === 0) return
  const done = await tryAct('resolveSide', { paths: chosen, side }, { quiet: true })
  const who = side === 'ours' ? 'yours' : 'theirs'
  if (done) toast(`Accepted ${who}`, chosen.join('\n'))
}

/** After a failed continue: a rebase may simply have stopped again at the next commit. */
const explainFailure = async (repo: string, op: Operation, err: unknown): Promise<void> => {
  const latest = await request('git.conflicts', { repo }).catch(() => null)
  const stoppedAgain = latest?.op && latest.files.length > 0
  if (stoppedAgain) {
    toast('Stopped at the next conflict', `${plural(latest.files.length, 'file')} to resolve`)
  } else if (/nothing to commit|now empty|is empty|allow-empty/i.test(errorText(err))) {
    toast(EMPTY_COMMIT.heading, EMPTY_COMMIT.advice, { kind: 'error' })
  } else {
    toastError(`${OP_TITLES[op]} could not continue`, err)
  }
}

/** Commits the merge, or continues or skips the stopped operation. */
const finish = async (
  step: FinishStep,
  op: Operation | null = dialog.info?.op ?? null,
): Promise<void> => {
  const { repo } = state
  if (step === 'commitMerge') {
    if (!(await mayCommit(repo, false))) return
    const done = await tryAct('commitMerge', {}, { success: 'Merge committed', repo })
    if (done && repo === state.repo) close()
    return
  }
  if (!op || !repo) return
  const closeIfShown = (): void => {
    if (repo === state.repo) close()
  }
  try {
    const done = await act(step, { what: op }, { quiet: true, repo, onLate: closeIfShown })
    if (!done) return
    toast(step === 'skip' ? 'Commit skipped' : `${OP_TITLES[op]} continued`)
  } catch (err) {
    await explainFailure(repo, op, err)
  }
  closeIfShown()
}

const firstSelected = (): string | undefined => [...dialog.selected][0]

const onClick = (e: MouseEvent): void => {
  const target = closest(e, '[data-cf]')
  if (target) {
    const action = target.dataset.cf ?? ''
    if (action === 'close') close()
    else if (action === 'ours' || action === 'theirs') void acceptSelected(action)
    else if (action === 'merge') {
      const path = firstSelected()
      if (path) void resolve(path)
    } else if (action.startsWith(FINISH_PREFIX)) {
      void finish(action.slice(FINISH_PREFIX.length) as FinishStep)
    }
    return
  }
  const row = closest(e, '.p-conflicts_row')
  if (row) selectRow(Number(row.dataset.i), e)
}

export const initConflictsDialog = (): void => {
  const box = host()
  box.addEventListener('click', onClick)
  box.addEventListener('mousedown', (e) => {
    if (e.target === box) close()
  })
  box.addEventListener('dblclick', (e) => {
    const row = closest(e, '.p-conflicts_row')
    const file = row && dialog.info?.files[Number(row.dataset.i)]
    if (file) void resolve(file.path)
  })
  box.addEventListener('keydown', (e) => {
    switch (e.key) {
      case 'Escape':
        e.preventDefault()
        close()
        break
      case 'Enter': {
        const path = firstSelected()
        if (!path || !closest(e, '.p-conflicts_list')) break
        e.preventDefault()
        void resolve(path)
        break
      }
    }
  })
}

export const conflictsDialog = {
  open,
  close,
  refresh,
  resolve,
  finish,
  isOpen: (): boolean => dialog.shown,
}
