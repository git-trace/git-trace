// Diff editor tab entry: reads the stub Orca opened (repository and which diff), shows it full height,
// and keeps a working-tree or staged diff current while the files change. The shared tab moves on to
// whichever diff is opened next.
import type { DiffStub } from '#src/modules/diff/diff.types.ts'
import { openBlameTab } from '../../blame/ui/blame-tab.service.ts'
import { $, $$, applyIcons, closest, icon } from '../../../core/ui/dom.utils.ts'
import { initTooltips } from '../../../core/ui/tooltip.ts'
import { diffMessage, statsHtml } from './diff.view.ts'
import { showFileDiff } from './image-diff.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { toastError } from '../../../core/ui/overlay.ts'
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
  const asked = stub
  if (!quiet) {
    diffMessage(host, 'Loading…')
    $('.js-stats').innerHTML = ''
  }
  try {
    const res = await request('git.diff', { repo: stub.repo, ...stub.query })
    // The shared tab may have moved on to another diff while git was working.
    if (stub !== asked) return
    $('.js-stats').innerHTML = statsHtml(
      showFileDiff(host, stub.repo, stub.query, res, { files: !stub.query.path }),
    )
  } catch (err) {
    if (!quiet && stub === asked) diffMessage(host, errorText(err))
  }
}

const renderHeader = (): void => {
  const st = stub.status === '?' ? 'N' : stub.status
  const chip = $('.js-st')
  chip.className = 'c-st js-st'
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
  $('.js-new-tab').hidden = stub.sharedTag === undefined
}

/** The shared tab's diff as of now: Orca may still hold the stub the tab was opened with. */
const latest = async (from: DiffStub): Promise<DiffStub> => {
  if (from.sharedTag === undefined) return from
  const reply = await request('diff.shared', { repo: from.repo }).catch(() => null)
  return reply?.stub ?? from
}

/** Moves the shared tab to another diff; the same one again only refreshes it, keeping the scroll. */
const show = (next: DiffStub): Promise<void> => {
  if (JSON.stringify(next) === JSON.stringify(stub)) return load(true)
  stub = next
  renderHeader()
  return load(false)
}

/** Keeps the shared tab's diff in a tab of its own, so the next click does not replace it. */
const openInNewTab = async (): Promise<void> => {
  const { sharedTag, ...own } = stub
  if (sharedTag === undefined) return
  try {
    await request('diff.open', { ...own, tag: sharedTag, newTab: true })
  } catch (err) {
    toastError('Could not open the diff', err)
  }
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
  stub = await latest(parsed)
  renderHeader()
  document.addEventListener('click', (e) => {
    const a = closest(e, '[data-a]')?.dataset.a
    if (a === 'reload') void load(true)
    else if (a === 'new-tab') void openInNewTab()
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
  orca.plugin.on('diff.shared', (p) => {
    if (p?.repo === stub.repo && stub.sharedTag !== undefined) void latest(stub).then(show)
  })
  addEventListener('focus', () => live() && later())
  await load(false)
}

void init()
