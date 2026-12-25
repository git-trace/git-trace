// Controller of the interactive rebase dialog: reads the commits from the chosen one up to HEAD, lets
// the person reorder them and pick what happens to each, then runs the rebase through the worker.
import type { Commit } from '#src/core/shared/git.types.ts'
import type { RebaseCommit } from '#src/modules/rebase/rebase.types.ts'
import { $, closest } from '../../../core/ui/dom.utils.ts'
import { plural, shortRev } from '../../../core/ui/format.utils.ts'
import { tryAct } from '../../../core/ui/git-actions.service.ts'
import { closePopups, toast, toastError } from '../../../core/ui/overlay.ts'
import { request } from '../../../core/ui/request.service.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { type RebaseFooter, dialogHtml } from './rebase-dialog.view.ts'
import {
  type DraftStep,
  changesNothing,
  draftSteps,
  moveStep,
  planProblem,
  toRequest,
} from './rebase-steps.ts'

// Reworded commits run the commit hooks; the worker gives up a little before this.
const REBASE_TIMEOUT_MS = 120_000

const MOVED_TITLE = 'Interactive rebase closed'
const MOVED_HINT = 'The panel moved to another repository or worktree. Nothing was rebased.'

const dialog = {
  /** The repository the plan was read from; the rebase runs there and nowhere else. */
  repo: '',
  from: '',
  title: '',
  original: [] as RebaseCommit[],
  steps: [] as DraftStep[],
  dragFrom: -1,
  bound: false,
}

const host = (): HTMLElement => $('#rebaseModal')

const footer = (): RebaseFooter => {
  const problem = planProblem(dialog.steps)
  if (problem) return { note: problem, ready: false }
  if (changesNothing(dialog.steps, dialog.original))
    return { note: 'Pick another action or move a commit to change the branch.', ready: false }
  return { note: '', ready: true }
}

/** Updates the note and the Start button only, so typing in a message box keeps its focus. */
const refreshFooter = (): void => {
  const { note, ready } = footer()
  $('.js-note', host()).textContent = note
  $<HTMLButtonElement>('[data-rb=start]', host()).disabled = !ready
}

/** Draws the dialog and puts the focus back on the action picker of row `focusRow`. */
const paint = (focusRow = -1): void => {
  host().innerHTML = dialogHtml(dialog.title, dialog.steps, footer())
  host().hidden = false
  if (focusRow >= 0) host().querySelector<HTMLElement>(`[data-act="${focusRow}"]`)?.focus()
}

const close = (): void => {
  host().hidden = true
  host().innerHTML = ''
}

/** Closes the dialog because the panel now shows another repository; a plan in the making is lost. */
export const closeRebase = (): void => {
  if (host().hidden) return
  const planned = !changesNothing(dialog.steps, dialog.original)
  close()
  if (planned) toast(MOVED_TITLE, MOVED_HINT, { kind: 'warn', timeout: 8000 })
}

const move = (from: number, to: number): void => {
  const moved = moveStep(dialog.steps, from, to)
  if (moved === dialog.steps) return
  dialog.steps = moved
  paint(to)
}

const start = async (): Promise<void> => {
  if (host().hidden || !footer().ready) return
  const { repo } = dialog
  const steps = toRequest(dialog.steps)
  const kept = steps.filter((s) => s.action !== 'drop').length
  close()
  const done = await tryAct(
    'rebaseSteps',
    { from: dialog.from, steps },
    { quiet: true, timeoutMs: REBASE_TIMEOUT_MS, repo },
  )
  if (!done) return
  // An edit step stops the rebase on purpose, without conflicts: say how to go on.
  const status = await request('git.status', { repo }).catch(() => null)
  if (status?.inProgress === 'rebase') {
    toast('Rebase paused', 'Amend the commit, then use Continue Rebase in the banner.', {
      kind: 'warn',
      timeout: 8000,
    })
  } else {
    toast('Rebase done', `${plural(kept, 'commit')} on the branch from here.`)
  }
}

const rowIndex = (e: Event): number => Number(closest(e, '.p-rebase_row')?.dataset.i ?? -1)

const onKey = (e: KeyboardEvent): void => {
  const inMessage = (e.target as HTMLElement).tagName === 'TEXTAREA'
  if (e.key === 'Escape' && !inMessage) {
    e.preventDefault()
    close()
  } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    void start()
  } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !inMessage) {
    e.preventDefault()
    const at = rowIndex(e)
    if (at >= 0) move(at, at + (e.key === 'ArrowUp' ? -1 : 1))
  }
}

const markDropTarget = (row: Element | null): void => {
  for (const marked of host().querySelectorAll('.is-over')) marked.classList.remove('is-over')
  row?.classList.add('is-over')
}

const bind = (): void => {
  if (dialog.bound) return
  dialog.bound = true
  const box = host()
  box.addEventListener('keydown', onKey)
  box.addEventListener('click', (e) => {
    const button = closest(e, '[data-rb]')?.dataset.rb
    if (button === 'cancel') close()
    else if (button === 'start') void start()
  })
  box.addEventListener('change', (e) => {
    const picker = closest<HTMLSelectElement>(e, 'select[data-act]')
    if (!picker) return
    const at = Number(picker.dataset.act)
    dialog.steps = dialog.steps.map((s, k) =>
      k === at ? { ...s, action: picker.value as DraftStep['action'] } : s,
    )
    paint(at)
  })
  box.addEventListener('input', (e) => {
    const field = closest<HTMLTextAreaElement>(e, 'textarea[data-msg]')
    if (!field) return
    const at = Number(field.dataset.msg)
    dialog.steps[at] = { ...dialog.steps[at], newMessage: field.value }
    refreshFooter()
  })
  box.addEventListener('dragstart', (e) => {
    dialog.dragFrom = rowIndex(e)
    e.dataTransfer?.setData('text/plain', String(dialog.dragFrom))
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  })
  box.addEventListener('dragover', (e) => {
    if (dialog.dragFrom < 0) return
    e.preventDefault()
    markDropTarget(closest(e, '.p-rebase_row'))
  })
  box.addEventListener('drop', (e) => {
    e.preventDefault()
    const target = rowIndex(e)
    const from = dialog.dragFrom
    dialog.dragFrom = -1
    if (target >= 0) move(from, target)
    else markDropTarget(null)
  })
  box.addEventListener('dragend', () => {
    dialog.dragFrom = -1
    markDropTarget(null)
  })
}

/** Opens the dialog for the commits from `commit` (included) up to HEAD. */
export const openRebase = async (commit: Commit): Promise<void> => {
  closePopups()
  const { repo } = state
  if (!repo) return
  let commits: RebaseCommit[]
  try {
    commits = (await git('git.rebasePlan', { from: commit.hash })).commits
  } catch (err) {
    return toastError('Cannot rebase from this commit', err)
  }
  if (repo !== state.repo) return
  const branch = state.branches?.head.branch ?? 'HEAD'
  Object.assign(dialog, {
    repo,
    from: commit.hash,
    title: `Rebase ${branch} from ${shortRev(commit.hash)} · ${plural(commits.length, 'commit')}`,
    original: commits,
    steps: draftSteps(commits),
    dragFrom: -1,
  })
  bind()
  paint(0)
}
