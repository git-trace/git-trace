// Markup of the commit details pane: who and when, message, refs, parents, actions and the file list.
import type { CommitDetails } from '#src/modules/log/log.types.ts'
import { icon } from '../../../core/ui/dom.utils.ts'
import {
  esc,
  initials,
  laneColor,
  nameColor,
  plural,
  relativeTime,
} from '../../../core/ui/format.utils.ts'
import { fileRowHtml } from './file-row.view.ts'
import { refBadges } from './log-render.ts'
import { classes, emptyNotice, tag } from './markup.ts'

export const EMPTY_DETAILS_HTML = emptyNotice(
  'No commit selected',
  'Pick a commit in the log to see its message and changed files.',
)

/** The buttons under a commit: the id goes into data-act-commit, then label and tooltip. */
export const COMMIT_ACTIONS = [
  ['checkout', 'Checkout', 'Check out the branch at this commit, or the commit itself (detached)'],
  ['branch', 'New Branch…', 'Create a branch starting at this commit'],
  ['pick', 'Cherry-Pick', 'Apply this commit on the current branch'],
  ['revert', 'Revert', 'Make a new commit that undoes this one'],
] as const

const BRANCH_NAMES_SHOWN = 8

const muted = (text: string): string => tag('span', { class: 'c-muted' }, text)

/** The "Branches" value: a placeholder while null (still being read), else the first names and a count. */
export const branchesHtml = (names: string[] | null): string => {
  if (names === null) return muted('Looking…')
  if (names.length === 0) return muted('None')
  const listed = names.slice(0, BRANCH_NAMES_SHOWN).map(esc).join(', ')
  const hidden = names.length - BRANCH_NAMES_SHOWN
  return hidden > 0 ? `${listed} and ${hidden} more` : listed
}

const metaRow = (label: string, valueHtml: string, extraClass?: string): string =>
  tag(
    'div',
    { class: classes('c-meta_row', extraClass) },
    tag('span', { class: 'c-meta_k' }, label) + tag('span', { class: 'c-meta_v' }, valueHtml),
  )

const whenText = (millis: number): string => new Date(millis).toLocaleString()

const authorBlock = (d: CommitDetails): string => {
  const avatar = tag(
    'span',
    { class: 'c-avatar', style: `--av:${nameColor(d.author)}`, 'aria-hidden': 'true' },
    esc(initials(d.author)),
  )
  const who = tag(
    'div',
    { class: 'c-commit_who' },
    tag('div', { class: 'c-commit_name', title: d.email }, esc(d.author)) +
      tag('div', { class: 'c-commit_when', title: whenText(d.time) }, esc(relativeTime(d.time))),
  )
  const hashChip = tag(
    'button',
    { class: 'c-hash_chip', 'data-copy': d.hash, title: 'Copy full hash' },
    icon('copy') + esc(d.hash.slice(0, 8)),
  )
  const closeButton = tag(
    'button',
    {
      class: 'c-icon_btn',
      'data-close-details': true,
      title: 'Close (Esc)',
      'aria-label': 'Close details',
    },
    icon('close'),
  )
  return tag('div', { class: 'c-commit_author' }, avatar + who + hashChip + closeButton)
}

// Authoring and committing within this gap count as one moment.
const SAME_MOMENT_MS = 60_000

/** The committer is worth a row when somebody else committed, or long after the author wrote it. */
const committerDiffers = (d: CommitDetails): boolean => {
  if (!d.committer) return false
  const gapMs = Math.abs(d.time - d.commitTime)
  return d.committer !== d.author || gapMs > SAME_MOMENT_MS
}

const parentLink = (hash: string): string =>
  tag('a', { class: 'c-hash', 'data-goto': hash, title: 'Go to commit' }, esc(hash.slice(0, 8)))

const metaBlock = (d: CommitDetails): string => {
  const rows: string[] = []
  if (committerDiffers(d)) {
    rows.push(metaRow('Committed', `${esc(d.committer)}, ${esc(whenText(d.commitTime))}`))
  }
  if (d.parents.length > 0) {
    rows.push(
      metaRow(d.parents.length > 1 ? 'Parents' : 'Parent', d.parents.map(parentLink).join(' ')),
    )
  }
  // The branches value is filled in later: that lookup is slow and starts once the selection rests.
  rows.push(metaRow('Branches', branchesHtml(null), 'js-branches'))
  return tag('div', { class: 'c-meta' }, rows.join(''))
}

const actionsBlock = (): string => {
  const buttons = COMMIT_ACTIONS.map(([id, label, tip]) =>
    tag('button', { class: 'c-btn is-small', 'data-act-commit': id, title: tip }, label),
  )
  return tag('div', { class: 'c-commit_acts' }, buttons.join(''))
}

/** The whole pane of one commit; `lane` is the colour index of its graph lane. */
export const commitPaneHtml = (d: CommitDetails, lane: number): string => {
  const [subject, ...rest] = d.message.split('\n')
  const body = rest.join('\n').trim()
  const chips = refBadges(d.refs, lane)
  const fileTitle = d.files.length > 0 ? plural(d.files.length, 'changed file') : 'No file changes'
  const compared = d.parents.length > 1 ? muted('compared with first parent') : ''

  const header = [
    authorBlock(d),
    tag('h2', { class: 'c-commit_subject' }, esc(subject)),
    body ? tag('p', { class: 'c-commit_body' }, esc(body)) : '',
    chips ? tag('div', { class: 'c-commit_refs' }, chips) : '',
    metaBlock(d),
    actionsBlock(),
  ]
  const sectionHead = tag('div', { class: 'c-section_head' }, tag('span', {}, fileTitle) + compared)
  const fileList = tag(
    'div',
    { class: 'c-files' },
    d.files.map((f, i) => fileRowHtml(f, i)).join(''),
  )
  return tag(
    'div',
    { class: 'p-details_scroll' },
    tag('div', { class: 'c-commit', style: `--lane:${laneColor(lane)}` }, header.join('')) +
      sectionHead +
      fileList,
  )
}
