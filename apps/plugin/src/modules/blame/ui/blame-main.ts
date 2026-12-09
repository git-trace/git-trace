// Blame / history editor tab: who last changed each line of a file, or every commit that changed it.
// A picked commit gets a card: open its diff, blame before it, blame at it, show it in the log.
import type { Blame, BlameStub, FileCommit } from '#src/modules/blame/blame.types.ts'
import type { DiffQuery } from '#src/modules/diff/diff.types.ts'
import { BLAME_ROW_H, createBlameRows, historyHtml, isUncommitted } from './blame-render.ts'
import { $, $$, applyIcons, closest, icon } from '../../../core/ui/dom.utils.ts'
import { initTooltips } from '../../../core/ui/tooltip.ts'
import { esc } from '../../../core/ui/format.utils.ts'
import { copyText, toastError } from '../../../core/ui/overlay.ts'
import { errorText, request } from '../../../core/ui/request.service.ts'
import { createVirtualList, type VirtualList } from '../../../core/ui/virtual-list.ts'

type View = { mode: BlameStub['mode']; path: string; rev: string | null }
/** What the card shows, from a blame commit or a history row. */
type Picked = {
  hash: string
  subject: string
  author: string
  time: number
  query: DiffQuery
  status: string
  /** Blame before this change: the commit and path before it. */
  before: { hash: string; path: string } | null
  /** Blame the file as it was right after this commit. */
  at: { hash: string; path: string } | null
}

const PAGE = 100
let stub: BlameStub
let view: View
const back: View[] = []
let blame: Blame | null = null
// The blame lines are a virtual list; selected is the picked commit's index in blame.commits, or -1.
let list: VirtualList | null = null
let selected = -1
let hist: FileCommit[] = []
let hasMore = false
let picked: Picked | null = null
let token = 0

const body = (): HTMLElement => $('.js-body')
/** Stops the blame list, if any, before the body shows something else. */
const releaseList = (): void => {
  list?.destroy()
  list = null
  body().classList.remove('is-lines')
}
const message = (text: string): void => {
  releaseList()
  body().innerHTML = `<div class="c-empty">${esc(text)}</div>`
}

const parseStub = (text: string): BlameStub | null => {
  try {
    const s = JSON.parse(text) as BlameStub
    return s?.v === 1 && typeof s.repo === 'string' && typeof s.path === 'string' ? s : null
  } catch {
    return null
  }
}

const renderHeader = (): void => {
  for (const b of $$('[data-mode]')) b.classList.toggle('is-active', b.dataset.mode === view.mode)
  $('.js-path').textContent = view.path
  $('.js-path').title = `${stub.repo}/${view.path}`
  $('.js-rev').textContent = view.rev ? `at ${view.rev.slice(0, 8)}` : 'working tree'
  $<HTMLButtonElement>('[data-a="back"]').hidden = !back.length
  document.title = `${view.path.split('/').pop()} (${view.mode})`
}

const renderCard = (): void => {
  const card = $('.js-card')
  card.hidden = !picked
  if (!picked) return
  const p = picked
  const btn = (a: string, label: string, ic: Parameters<typeof icon>[0]): string =>
    `<button class="c-btn is-small" data-a="${a}">${icon(ic)}${label}</button>`
  card.innerHTML = `<div class="p-blame_card_head"><code>${p.hash.slice(0, 8)}</code><strong>${esc(p.subject)}</strong></div>
    <div class="p-blame_card_meta">${esc(p.author)} · ${esc(new Date(p.time).toLocaleString())}</div>
    <div class="p-blame_card_acts">
      ${btn('diff', 'Open diff', 'changes')}
      ${p.before ? btn('before', 'Blame before this change', 'back') : ''}
      ${p.at ? btn('at', 'Blame at this commit', 'history') : ''}
      ${btn('log', 'Show in log', 'open')}
      ${btn('copy', 'Copy hash', 'copy')}
      <span class="l-spacer"></span>
      <button class="c-icon_btn" data-a="unpick" title="Close" aria-label="Close">${icon('close')}</button>
    </div>`
}

const pickBlame = (c: number): void => {
  const commit = blame?.commits[c]
  if (!commit || isUncommitted(commit.hash)) {
    picked = null
    selected = -1
  } else {
    selected = c
    const prev = commit.previous
    picked = {
      hash: commit.hash,
      subject: commit.summary,
      author: commit.author,
      time: commit.time,
      query: {
        hash: commit.hash,
        parent: prev?.hash ?? null,
        path: commit.path || view.path,
        oldPath: prev?.path,
      },
      status: prev ? 'M' : 'A',
      before: prev,
      at: null,
    }
  }
  list?.refresh()
  renderCard()
}

const pickHistory = (i: number): void => {
  const c = hist[i]
  for (const r of $$('.p-hist_row.is-sel')) r.classList.remove('is-sel')
  if (!c) picked = null
  else {
    $(`.p-hist_row[data-i="${i}"]`).classList.add('is-sel')
    const parent = c.parents[0] ?? null
    const deleted = c.status === 'D'
    picked = {
      hash: c.hash,
      subject: c.subject,
      author: c.author,
      time: c.time,
      query: { hash: c.hash, parent, path: c.path, oldPath: c.oldPath },
      status: c.status,
      before: null,
      at: deleted
        ? parent
          ? { hash: parent, path: c.path }
          : null
        : { hash: c.hash, path: c.path },
    }
  }
  renderCard()
}

const showLines = (b: Blame): void => {
  releaseList()
  const rows = createBlameRows(b)
  body().classList.add('is-lines')
  list = createVirtualList({
    scroller: body(),
    rowHeight: BLAME_ROW_H,
    render: (i) => rows.html(i, selected),
  })
  list.setWidth(rows.width)
  list.setCount(b.lines.length)
}

/** quiet keeps what is shown (and where it is scrolled) while reading, and on a failed read. */
const loadBlame = async (quiet: boolean): Promise<void> => {
  const t = ++token
  if (!quiet) message('Reading blame…')
  try {
    const b = await request('git.blame', { repo: stub.repo, path: view.path, rev: view.rev })
    if (t !== token) return
    const top = body().scrollTop
    blame = b
    if (b.lines.length) showLines(b)
    else message('This file is empty.')
    if (quiet) body().scrollTop = top
    // The picked commit stays picked when it still owns lines; pickBlame(-1) clears the card.
    if (picked) pickBlame(b.commits.findIndex((c) => c.hash === picked?.hash))
  } catch (err) {
    if (t === token && !quiet) message(errorText(err))
  }
}

const renderHistory = (): void => {
  releaseList()
  const more = hasMore
    ? '<button class="c-btn is-small p-hist_more" data-a="more">Load more</button>'
    : ''
  body().innerHTML = hist.length
    ? `<div class="p-hist">${historyHtml(hist, 0, view.path)}</div>${more}`
    : '<div class="c-empty">No commits changed this file.</div>'
}

const loadHistory = async (quiet: boolean, more = false): Promise<void> => {
  const t = ++token
  if (!quiet && !more) message('Reading history…')
  try {
    const skip = more ? hist.length : 0
    const res = await request('git.fileHistory', {
      repo: stub.repo,
      path: view.path,
      rev: view.rev,
      skip,
      limit: PAGE,
    })
    if (t !== token) return
    const top = body().scrollTop
    hist = more ? [...hist, ...res.commits] : res.commits
    hasMore = res.hasMore
    renderHistory()
    if (quiet || more) body().scrollTop = top
    const again = picked ? hist.findIndex((c) => c.hash === picked?.hash) : -1
    if (again >= 0) pickHistory(again)
  } catch (err) {
    if (t === token && !quiet) message(errorText(err))
  }
}

const load = (quiet = false): Promise<void> =>
  view.mode === 'blame' ? loadBlame(quiet) : loadHistory(quiet)

const go = (next: View, remember = true): void => {
  if (remember) back.push(view)
  view = next
  picked = null
  selected = -1
  renderHeader()
  renderCard()
  void load()
}

const onAction = async (a: string): Promise<void> => {
  const p = picked
  if (a === 'back') {
    const prev = back.pop()
    if (prev) go(prev, false)
  } else if (a === 'reload') void load(true)
  else if (a === 'more') void loadHistory(true, true)
  else if (a === 'unpick') (view.mode === 'blame' ? pickBlame : pickHistory)(-1)
  else if (!p) return
  else if (a === 'diff') {
    const short = p.hash.slice(0, 8)
    await request('diff.open', {
      v: 1,
      repo: stub.repo,
      query: p.query,
      status: p.status,
      where: `${short} · ${p.subject}`,
      tag: short,
    }).catch((err) => toastError('Could not open the diff', err))
  } else if (a === 'before' && p.before)
    go({ mode: 'blame', path: p.before.path, rev: p.before.hash })
  else if (a === 'at' && p.at) go({ mode: 'blame', path: p.at.path, rev: p.at.hash })
  else if (a === 'log')
    await request('ui.show', { repo: stub.repo, tab: 'log', commit: p.hash, reveal: true }).catch(
      (err) => toastError('Could not show the commit', err),
    )
  else if (a === 'copy') await copyText(p.hash)
}

const init = async (): Promise<void> => {
  applyIcons()
  initTooltips()
  const doc = await orca.document?.get()
  const parsed = doc?.content.kind === 'text' ? parseStub(doc.content.text) : null
  if (!parsed) return message('Not a blame file. Open blame from the Git Trace panel.')
  stub = parsed
  view = { mode: stub.mode === 'history' ? 'history' : 'blame', path: stub.path, rev: stub.rev }
  renderHeader()
  document.addEventListener('click', (e) => {
    const mode = closest(e, '[data-mode]')?.dataset.mode as View['mode'] | undefined
    if (mode) return mode === view.mode ? undefined : go({ ...view, mode })
    const act = closest(e, '[data-a]')
    if (act) return void onAction(act.dataset.a as string)
    const row = closest(e, '.p-blame_row')
    if (row) return pickBlame(Number(row.dataset.c))
    const h = closest(e, '.p-hist_row')
    if (h) pickHistory(Number(h.dataset.i))
  })
  document.addEventListener('dblclick', (e) => {
    if (closest(e, '.p-hist_row')) void onAction('diff')
  })
  // The working tree changes under it; a commit never does.
  let timer = 0
  const later = (): void => {
    if (view.rev) return
    clearTimeout(timer)
    timer = setTimeout(() => void load(true), 300)
  }
  orca.plugin.on('repo.changed', (p) => p?.repo === stub.repo && later())
  addEventListener('focus', later)
  await load()
}

void init()
