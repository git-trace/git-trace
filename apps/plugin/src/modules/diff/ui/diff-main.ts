// Diff editor tab entry: reads the stub Orca opened (repository and which diff), shows it full height,
// and keeps a working-tree or staged diff current while the files change.
import type { DiffStub } from '#src/modules/diff/diff.types.ts'
import { openBlameTab } from '../../blame/ui/blame-tab.service.ts'
import { $, $$, applyIcons, closest, icon } from '../../../core/ui/dom.utils.ts'
import { initTooltips } from '../../../core/ui/tooltip.ts'
import { diffMessage, statsHtml } from './diff.view.ts'
import { showFileDiff } from './image-diff.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { errorText, request } from '../../../core/ui/request.service.ts'

let stub: DiffStub

const parseStub = (text: string): DiffStub | null => {
  try {
    const s = JSON.parse(text) as DiffStub
    return s?.v === 1 && typeof s.repo === 'string' && s.query && typeof s.query === 'object'
      ? s
      : null
  } catch {
    return null
  }
}

/** A commit or stash diff never changes; the working tree and the index do. */
const live = (): boolean => !stub.query.hash && !stub.query.stash

/** Reads and shows the diff; quiet keeps what is shown (and its scroll) when the read fails. */
const load = async (quiet: boolean): Promise<void> => {
  const host = $('.c-diff')
  if (!quiet) diffMessage(host, 'Loading…')
  try {
    const res = await request('git.diff', { repo: stub.repo, ...stub.query })
    $('.js-stats').innerHTML = statsHtml(
      showFileDiff(host, stub.repo, stub.query, res, { files: !stub.query.path }),
    )
  } catch (err) {
    if (!quiet) diffMessage(host, errorText(err))
  }
}

const renderHeader = (): void => {
  const st = stub.status === '?' ? 'N' : stub.status
  const chip = $('.js-st')
  if (stub.query.stash) chip.innerHTML = icon('stash')
  else {
    chip.textContent = st
    chip.classList.add(`is-${st}`)
  }
  const shown = stub.query.path ?? stub.where
  const from =
    stub.query.oldPath && stub.query.oldPath !== stub.query.path ? `${stub.query.oldPath} → ` : ''
  $('.js-path').innerHTML = esc(from + shown)
  $('.js-path').title = `${stub.repo}/${shown}`
  $('.js-where').textContent = stub.where
  $('.js-where').title = stub.where
  document.title = shown
  // Blame and history need one file that git knows; stashes and untracked files have none.
  const known = !!stub.query.path && !stub.query.stash && !stub.query.untracked && st !== 'N'
  for (const b of $$('.js-file-act')) b.hidden = !known
}

/** Blame / history of the file in the version this diff shows (before a deletion: the parent). */
const openFileTab = (mode: 'blame' | 'history'): void => {
  const q = stub.query
  if (!q.path) return
  const gone = stub.status === 'D'
  let rev: string | null = null
  if (q.hash) rev = gone && mode === 'blame' ? (q.parent ?? null) : q.hash
  else if (q.staged || gone) rev = 'HEAD'
  void openBlameTab(stub.repo, q.path, rev, mode)
}

const init = async (): Promise<void> => {
  applyIcons()
  initTooltips()
  const doc = await orca.document?.get()
  const parsed = doc?.content.kind === 'text' ? parseStub(doc.content.text) : null
  if (!parsed)
    return diffMessage($('.c-diff'), 'Not a diff file. Open diffs from the Git Trace panel.')
  stub = parsed
  renderHeader()
  document.addEventListener('click', (e) => {
    const a = closest(e, '[data-a]')?.dataset.a
    if (a === 'reload') void load(true)
    else if (a === 'blame' || a === 'history') openFileTab(a)
  })
  let timer = 0
  const later = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => void load(true), 250)
  }
  orca.plugin.on('repo.changed', (p) => {
    if (p?.repo === stub.repo && live()) later()
  })
  addEventListener('focus', () => live() && later())
  await load(false)
}

void init()
