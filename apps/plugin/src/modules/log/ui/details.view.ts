// Commit details: author, message, refs, parents, the branches holding the commit (read lazily, since
// `git branch --contains` is slow on big repositories) and the changed files with their diffs.
import type { ChangedFile, Commit } from '#src/core/shared/git.types.ts'
import type { CommitDetails } from '#src/modules/log/log.types.ts'
import {
  checkout,
  cherryPick,
  newBranch,
  revertCommit,
} from '../../branches/ui/branch-ops.service.ts'
import { $, closest, icon } from '../../../core/ui/dom.utils.ts'
import { openBlameTab } from '../../blame/ui/blame-tab.service.ts'
import { openDiffTab } from '../../diff/ui/diff-tab.service.ts'
import { diffMessage, statsHtml } from '../../diff/ui/diff.view.ts'
import { showFileDiff } from '../../diff/ui/image-diff.ts'
import {
  esc,
  initials,
  laneColor,
  nameColor,
  plural,
  relativeTime,
  splitPath,
} from '../../../core/ui/format.utils.ts'
import { refBadges } from './log-render.ts'
import { clearSelection, gotoCommit } from './log.view.ts'
import { copyText, showMenu } from '../../../core/ui/overlay.ts'
import { git, state } from '../../../shell/panel.store.ts'
import { errorText } from '../../../core/ui/request.service.ts'
import { STATUS_NAMES } from '../../../core/ui/ui.constants.ts'

let token = 0
let branchesTimer = 0
const pane = (): HTMLElement => $('#detailsPane')

export const renderDetailsEmpty = (): void => {
  state.selected = null
  state.details = null
  pane().innerHTML =
    '<div class="c-empty"><strong>No commit selected</strong>Pick a commit in the log to see its message and changed files.</div>'
  $('#logView').classList.add('is-no-details')
}

/** One changed file: status letter, name, folder. Shared with the Changes tab. */
export const fileRowHtml = (f: ChangedFile, i: number, extra = '', selected = false): string => {
  const { name, dir } = splitPath(f.path)
  const st = f.status
  const label = STATUS_NAMES[st] ?? st
  const title = `${label}: ${f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}`
  const counts =
    f.add === undefined
      ? ''
      : f.add === null
        ? '<span class="c-file_num c-muted">bin</span>'
        : `<span class="c-file_num"><span class="is-add">+${f.add}</span><span class="is-del">−${f.del}</span></span>`
  return `<div class="c-file${selected ? ' is-selected' : ''}" data-i="${i}" title="${esc(title)}"><span class="c-st is-${esc(st === '?' ? 'N' : st)}" aria-label="${esc(label)}">${esc(st === '?' ? 'N' : st)}</span><span class="c-file_name">${esc(name)}</span><span class="c-file_dir">${esc(dir)}</span>${counts}${extra}</div>`
}

const laneOf = (hash: string): number => {
  const i = state.commits.findIndex((c) => c.hash === hash)
  return i >= 0 ? state.rows[i].color : 0
}

const metaRow = (k: string, v: string, cls = ''): string =>
  `<div class="c-meta_row ${cls}"><span class="c-meta_k">${k}</span><span class="c-meta_v">${v}</span></div>`

const branchesHtml = (names: string[] | null): string => {
  if (names === null) return '<span class="c-muted">Looking…</span>'
  if (!names.length) return '<span class="c-muted">None</span>'
  const shown = names.slice(0, 8).map(esc).join(', ')
  return names.length > 8 ? `${shown} and ${names.length - 8} more` : shown
}

const ACTS = [
  ['checkout', 'Checkout', 'Check out the branch at this commit, or the commit itself (detached)'],
  ['branch', 'New Branch…', 'Create a branch starting at this commit'],
  ['pick', 'Cherry-Pick', 'Apply this commit on the current branch'],
  ['revert', 'Revert', 'Make a new commit that undoes this one'],
] as const

/** The details as a log commit, for the actions the log menu shares. */
const asCommit = (d: CommitDetails): Commit => ({ ...d, subject: d.message.split('\n')[0] })

const runAct = (a: string, d: CommitDetails): void => {
  const local = d.refs.find((r) => r.type === 'local')
  if (a === 'checkout') void (local ? checkout(local.name) : checkout(d.hash, { detach: true }))
  else if (a === 'branch') void newBranch(d.hash)
  else if (a === 'pick') void cherryPick(asCommit(d))
  else if (a === 'revert') void revertCommit(asCommit(d))
}

const renderDetails = (d: CommitDetails): void => {
  const [subject, ...bodyLines] = d.message.split('\n')
  const body = bodyLines.join('\n').trim()
  const lane = laneOf(d.hash)
  const refs = refBadges(d.refs, lane)
  const committer =
    d.committer && (d.committer !== d.author || Math.abs(d.commitTime - d.time) > 60_000)
  const parents = d.parents
    .map(
      (p) =>
        `<a class="c-hash" data-goto="${esc(p)}" title="Go to commit">${esc(p.slice(0, 8))}</a>`,
    )
    .join(' ')
  const n = d.files.length
  pane().innerHTML = `<div class="p-details_scroll">
    <div class="c-commit" style="--lane:${laneColor(lane)}">
      <div class="c-commit_author">
        <span class="c-avatar" style="--av:${nameColor(d.author)}" aria-hidden="true">${esc(initials(d.author))}</span>
        <div class="c-commit_who">
          <div class="c-commit_name" title="${esc(d.email)}">${esc(d.author)}</div>
          <div class="c-commit_when" title="${esc(new Date(d.time).toLocaleString())}">${esc(relativeTime(d.time))}</div>
        </div>
        <button class="c-hash_chip" data-copy="${esc(d.hash)}" title="Copy full hash">${icon('copy')}${esc(d.hash.slice(0, 8))}</button>
        <button class="c-icon_btn" data-close-details title="Close (Esc)" aria-label="Close details">${icon('close')}</button>
      </div>
      <h2 class="c-commit_subject">${esc(subject)}</h2>
      ${body ? `<p class="c-commit_body">${esc(body)}</p>` : ''}
      ${refs ? `<div class="c-commit_refs">${refs}</div>` : ''}
      <div class="c-meta">
        ${committer ? metaRow('Committed', `${esc(d.committer)}, ${esc(new Date(d.commitTime).toLocaleString())}`) : ''}
        ${d.parents.length ? metaRow(d.parents.length > 1 ? 'Parents' : 'Parent', parents) : ''}
        ${metaRow('Branches', branchesHtml(null), 'js-branches')}
      </div>
      <div class="c-commit_acts">${ACTS.map(([a, label, title]) => `<button class="c-btn is-small" data-act-commit="${a}" title="${title}">${label}</button>`).join('')}</div>
    </div>
    <div class="c-section_head"><span>${n ? plural(n, 'changed file') : 'No file changes'}</span>${
      d.parents.length > 1 ? '<span class="c-muted">compared with first parent</span>' : ''
    }</div>
    <div class="c-files">${d.files.map((f, i) => fileRowHtml(f, i)).join('')}</div></div>`
  $('#logView').classList.remove('is-no-details')
}

/** Branches containing the commit, once the selection has rested (arrowing through the log stays fast). */
const scheduleBranches = (d: CommitDetails, t: number): void => {
  clearTimeout(branchesTimer)
  branchesTimer = setTimeout(async () => {
    const names = await git('git.containedIn', { hash: d.hash }).catch(() => [] as string[])
    if (t !== token) return
    const cell = pane().querySelector('.js-branches .c-meta_v')
    if (cell) cell.innerHTML = branchesHtml(names)
  }, 400)
}

export const loadDetails = async (hash: string): Promise<void> => {
  const t = ++token
  try {
    const d = await git('git.details', { hash })
    if (t !== token) return
    state.details = d
    renderDetails(d)
    scheduleBranches(d, t)
  } catch (err) {
    if (t === token) pane().innerHTML = `<div class="c-empty">${esc(errorText(err))}</div>`
  }
}

const showCommitDiff = async (d: CommitDetails, f: ChangedFile): Promise<void> => {
  const st = f.status === '?' ? 'N' : f.status
  pane().innerHTML = `<div class="c-pane_head"><button class="c-icon_btn" title="Back to commit" data-back>${icon('back')}</button><span class="c-st is-${esc(st)}">${esc(st)}</span><span class="c-pane_title" title="${esc(f.path)}">${esc(f.path)}</span><span class="js-stats"></span></div><div class="c-diff"></div>`
  const host = $('.c-diff', pane())
  diffMessage(host, 'Loading…')
  try {
    const query = { hash: d.hash, parent: d.parents[0] ?? null, path: f.path, oldPath: f.oldPath }
    const res = await git('git.diff', query)
    if (state.details !== d || !host.isConnected) return
    $('.js-stats', pane()).innerHTML = statsHtml(showFileDiff(host, state.repo ?? '', query, res))
  } catch (err) {
    diffMessage(host, errorText(err))
  }
}

/** The full message of a commit for the clipboard; the subject when the details cannot be read. */
export const copyMessage = async (c: Commit): Promise<void> => {
  try {
    const d =
      state.details?.hash === c.hash ? state.details : await git('git.details', { hash: c.hash })
    await copyText(d.message)
  } catch {
    await copyText(c.subject)
  }
}

/** A changed file of the commit: its diff in a tab or in the panel, as the diffOpen setting says. */
const openFile = (d: CommitDetails, f: ChangedFile): void => {
  if (!state.diffInTab) return void showCommitDiff(d, f)
  const short = d.hash.slice(0, 8)
  const query = { hash: d.hash, parent: d.parents[0] ?? null, path: f.path, oldPath: f.oldPath }
  void openDiffTab(query, f.status, `${short} · ${d.message.split('\n')[0]}`, short)
}

export const initDetails = (): void => {
  pane().addEventListener('click', (e) => {
    const d = state.details
    if (!d) return
    if (closest(e, '[data-back]')) return renderDetails(d)
    if (closest(e, '[data-close-details]')) return clearSelection()
    const act = closest(e, '[data-act-commit]')
    if (act) return runAct(act.dataset.actCommit as string, d)
    const copy = closest(e, '[data-copy]')
    if (copy) return void copyText(copy.dataset.copy as string)
    const go = closest(e, '[data-goto]')
    if (go) return void gotoCommit(go.dataset.goto as string)
    const file = closest(e, '.c-files .c-file')
    if (file) openFile(d, d.files[Number(file.dataset.i)])
  })
  pane().addEventListener('contextmenu', (e) => {
    const d = state.details
    const file = closest(e, '.c-files .c-file')
    const f = d && file ? d.files[Number(file.dataset.i)] : null
    if (!d || !f) return
    // A file deleted here is blamed as it was just before.
    const gone = f.status === 'D'
    const parent = d.parents[0] ?? null
    showMenu(e, [
      { label: 'Open Diff', run: () => openFile(d, f) },
      '-',
      {
        label: gone ? 'Blame Before This Commit' : 'Blame at This Commit',
        disabled: gone && !parent,
        run: () => openBlameTab(state.repo, f.path, gone ? parent : d.hash, 'blame'),
      },
      { label: 'File History', run: () => openBlameTab(state.repo, f.path, d.hash, 'history') },
      { label: 'Copy Path', run: () => copyText(f.path) },
    ])
  })
}
