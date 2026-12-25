// The commit details pane: loads a commit when it is selected, draws it, fills in the branches that
// contain it a moment later and routes the clicks inside the pane.
import type { ChangedFile, Commit } from '#src/core/shared/git.types.ts'
import type { CommitDetails } from '#src/modules/log/log.types.ts'
import { $, closest } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { avatarHtml } from '../../avatars/ui/avatar.view.ts'
import { onAvatarsChange } from '../../avatars/ui/avatars.store.ts'
import { copyText } from '../../../core/ui/overlay.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { git, state } from '../../../shell/panel.store.ts'
import {
  checkout,
  cherryPick,
  newBranch,
  revertCommit,
} from '../../branches/ui/branch-ops.service.ts'
import { wantsNewTab } from '../../diff/ui/diff-tab.service.ts'
import { branchesHtml, commitPaneHtml, EMPTY_DETAILS_HTML } from './details-render.ts'
import { detailsPane, openCommitFile, showCommitFileMenu } from './details-files.ts'
import { clearSelection, gotoCommit } from './log.view.ts'

// How long a selection must rest before the (slow) branches lookup starts.
const BRANCHES_DELAY_MS = 400

// Increases with every load; a result that arrives for an older number is dropped.
let loadSeq = 0
let branchesTimer = 0

/** Empties the pane. A commit still being read is not shown when it arrives. */
export const resetDetails = (): void => {
  loadSeq += 1
  clearTimeout(branchesTimer)
  Object.assign(state, { selected: null, details: null })
  detailsPane().innerHTML = EMPTY_DETAILS_HTML
  $('#logView').classList.add('is-no-details')
}

/** The lane colour of a commit shown in the log; 0 when it is not among the loaded rows. */
const laneColorOf = (hash: string): number => {
  const row = state.commits.findIndex((c) => c.hash === hash)
  return row < 0 ? 0 : state.rows[row].color
}

const drawCommit = (d: CommitDetails): void => {
  detailsPane().innerHTML = commitPaneHtml(d, laneColorOf(d.hash))
  $('#logView').classList.remove('is-no-details')
}

/** Swaps the author's avatar for the picture that has arrived (or back to initials), nothing else. */
const refreshAvatar = (): void => {
  const shown = state.details
  const current = detailsPane().querySelector('.c-commit_author .c-avatar')
  if (!shown || !current) return
  const next = avatarHtml(shown.author, shown.email, 'card')
  const showsPicture = current.querySelector('img') !== null
  if (showsPicture !== next.includes('<img')) current.outerHTML = next
}

/** Looks up the branches containing the commit once the selection has settled, so arrowing is cheap. */
const lookUpBranchesLater = (d: CommitDetails, seq: number): void => {
  clearTimeout(branchesTimer)
  branchesTimer = setTimeout(async () => {
    const names = await git('git.containedIn', { hash: d.hash }).catch((): string[] => [])
    if (seq !== loadSeq) return
    const cell = detailsPane().querySelector('.js-branches .c-meta_v')
    if (cell) cell.innerHTML = branchesHtml(names)
  }, BRANCHES_DELAY_MS)
}

export const loadDetails = async (hash: string): Promise<void> => {
  const seq = ++loadSeq
  try {
    const d = await git('git.details', { hash })
    if (seq !== loadSeq) return
    state.details = d
    drawCommit(d)
    lookUpBranchesLater(d, seq)
  } catch (failure) {
    if (seq === loadSeq)
      detailsPane().innerHTML = `<div class="c-empty">${esc(errorText(failure))}</div>`
  }
}

/** Puts the full message of a commit on the clipboard, or just its subject when that cannot be read. */
export const copyMessage = async (commit: Commit): Promise<void> => {
  try {
    const loaded = state.details?.hash === commit.hash ? state.details : null
    const full = loaded ?? (await git('git.details', { hash: commit.hash }))
    await copyText(full.message)
  } catch {
    await copyText(commit.subject)
  }
}

/** The details seen as a log commit, so that the log menu's actions can be reused on them. */
const asLogCommit = (d: CommitDetails): Commit => ({ ...d, subject: d.message.split('\n')[0] })

const runCommitAction = (action: string, d: CommitDetails): void => {
  switch (action) {
    case 'checkout': {
      const branch = d.refs.find((r) => r.type === 'local')
      void (branch ? checkout(branch.name) : checkout(d.hash, { detach: true }))
      return
    }
    case 'branch':
      void newBranch(d.hash)
      return
    case 'pick':
      void cherryPick(asLogCommit(d))
      return
    case 'revert':
      void revertCommit(asLogCommit(d))
      return
  }
}

/** The changed file under the pointer, if the event happened on a row of the file list. */
const fileUnder = (e: Event, commit: CommitDetails): ChangedFile | null => {
  const row = closest(e, '.c-files .c-file')
  return row ? (commit.files[Number(row.dataset.i)] ?? null) : null
}

export const initDetails = (): void => {
  const pane = detailsPane()
  onAvatarsChange(refreshAvatar)
  pane.addEventListener('click', (e) => {
    const commit = state.details
    if (!commit) return
    if (closest(e, '[data-back]')) return drawCommit(commit)
    if (closest(e, '[data-close-details]')) return clearSelection()
    const action = closest(e, '[data-act-commit]')
    if (action) return runCommitAction(action.dataset.actCommit as string, commit)
    const copyTarget = closest(e, '[data-copy]')
    if (copyTarget) return void copyText(copyTarget.dataset.copy as string)
    const parentLink = closest(e, '[data-goto]')
    if (parentLink) return void gotoCommit(parentLink.dataset.goto as string)
    const file = fileUnder(e, commit)
    if (file) openCommitFile(commit, file, wantsNewTab(e))
  })
  pane.addEventListener('contextmenu', (e) => {
    const commit = state.details
    const file = commit ? fileUnder(e, commit) : null
    if (commit && file) showCommitFileMenu(e, commit, file)
  })
}
