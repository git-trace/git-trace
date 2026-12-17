// The changed files of a commit in the details pane: opening a file's diff (in the pane or in an
// editor tab, as the diffOpen setting says) and the right-click menu of a file.
import type { ChangedFile } from '#src/core/shared/git.types.ts'
import type { CommitDetails } from '#src/modules/log/log.types.ts'
import { $, icon } from '../../../core/ui/dom.utils.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { copyText, showMenu } from '../../../core/ui/overlay.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { openBlameTab } from '../../blame/ui/blame-tab.service.ts'
import { openDiffTab } from '../../diff/ui/diff-tab.service.ts'
import { diffMessage, statsHtml } from '../../diff/ui/diff.view.ts'
import { showFileDiff } from '../../diff/ui/image-diff.ts'
import { tag } from './markup.ts'

export const detailsPane = (): HTMLElement => $('#detailsPane')

/** What the worker needs to diff one file of a commit against the commit's first parent. */
const diffRequest = (d: CommitDetails, file: ChangedFile) => ({
  hash: d.hash,
  parent: d.parents[0] ?? null,
  path: file.path,
  oldPath: file.oldPath,
})

/** Replaces the pane with the diff of one file, under a header with a way back to the commit. */
const showDiffInPane = async (d: CommitDetails, file: ChangedFile): Promise<void> => {
  const letter = file.status === '?' ? 'N' : file.status
  const backButton = tag(
    'button',
    { class: 'c-icon_btn', title: 'Back to commit', 'data-back': true },
    icon('back'),
  )
  const header = tag(
    'div',
    { class: 'c-pane_head' },
    backButton +
      tag('span', { class: `c-st is-${letter}` }, esc(letter)) +
      tag('span', { class: 'c-pane_title', title: file.path }, esc(file.path)) +
      tag('span', { class: 'js-stats' }),
  )
  detailsPane().innerHTML = header + tag('div', { class: 'c-diff' })
  const host = $('.c-diff', detailsPane())
  diffMessage(host, 'Loading…')
  try {
    const request = diffRequest(d, file)
    const result = await git('git.diff', request)
    // The user went elsewhere while it loaded.
    if (state.details !== d || !host.isConnected) return
    const stats = showFileDiff(host, state.repo ?? '', request, result)
    $('.js-stats', detailsPane()).innerHTML = statsHtml(stats)
  } catch (failure) {
    diffMessage(host, errorText(failure))
  }
}

/** Shows a file's diff where the diffOpen setting says; newTab always takes a tab of its own. */
export const openCommitFile = (d: CommitDetails, file: ChangedFile, newTab = false): void => {
  if (!state.diffInTab && !newTab) {
    void showDiffInPane(d, file)
    return
  }
  const shortHash = d.hash.slice(0, 8)
  const [subject] = d.message.split('\n')
  const where = `${shortHash} · ${subject}`
  void openDiffTab(diffRequest(d, file), file.status, where, shortHash, newTab)
}

export const showCommitFileMenu = (e: MouseEvent, d: CommitDetails, file: ChangedFile): void => {
  // A deleted file has nothing to blame at this commit; blame it as it was just before.
  const deleted = file.status === 'D'
  const before = d.parents[0] ?? null
  showMenu(e, [
    { label: 'Open Diff', run: () => openCommitFile(d, file) },
    { label: 'Open Diff in New Tab', run: () => openCommitFile(d, file, true) },
    '-',
    {
      label: deleted ? 'Blame Before This Commit' : 'Blame at This Commit',
      disabled: deleted && !before,
      run: () => openBlameTab(state.repo, file.path, deleted ? before : d.hash, 'blame'),
    },
    { label: 'File History', run: () => openBlameTab(state.repo, file.path, d.hash, 'history') },
    { label: 'Copy Path', run: () => copyText(file.path) },
  ])
}
