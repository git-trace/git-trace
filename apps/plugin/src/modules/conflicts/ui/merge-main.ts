// Merge editor tab entry: reads the stub Orca opened (repository and path), loads the conflict from the
// worker, and shows the three-way editor, a whole-file choice, or what happened to the conflict. When
// the file gets another conflict meanwhile, the tab follows it, unless that would lose merged work.
import type {
  ConflictData,
  ConflictInfo,
  MergeStub,
} from '#src/modules/conflicts/conflicts.types.ts'
import { $, applyIcons, closest } from '../../../core/ui/dom.utils.ts'
import { initTooltips } from '../../../core/ui/tooltip.ts'
import { esc, plural } from '../../../core/ui/format.utils.ts'
import type { MergeSide } from '#src/modules/conflicts/ui/merge-model.ts'
import { createMergeDraft, type MergeWork } from './merge-draft.ts'
import { mountMergeEditor } from './merge-editor.ts'
import { sendWrite, watchJobs } from '../../../core/ui/jobs.service.ts'
import { ask, copyText, toast, toastError } from '../../../core/ui/overlay.ts'
import { errorText, request } from '../../../core/ui/request.service.ts'
import { loadConflict, saveResult } from './merge-transfer.service.ts'

let stub: MergeStub
let editor: ReturnType<typeof mountMergeEditor> | null = null
/** The conflict on screen; every write names it, so that no other one is overwritten. */
let shown: ConflictData | null = null
let draft: ReturnType<typeof createMergeDraft>
let loads = 0
let finished = false
let writing = false

const parseStub = (text: string): MergeStub | null => {
  try {
    const s = JSON.parse(text) as MergeStub
    return s?.v === 1 && typeof s.repo === 'string' && typeof s.path === 'string' ? s : null
  } catch {
    return null
  }
}

const unsavedWork = (): MergeWork | null =>
  shown && !finished && editor?.dirty()
    ? { v: 1, stamp: shown.stamp, merge: editor.merge(), text: editor.text() }
    : null

/** Replaces the editor with a message card; actions are [data-s] buttons. */
const showState = (title: string, body: string, actions = ''): void => {
  editor?.destroy()
  editor = null
  $('#editor').hidden = true
  $('.p-merge').classList.add('is-state')
  const el = $('#state')
  el.hidden = false
  el.innerHTML = `<div class="p-merge_card"><h2>${esc(title)}</h2><p>${esc(body)}</p><div class="p-merge_card_acts">${actions}</div></div>`
}

const button = (s: string, label: string, primary = false): string =>
  `<button class="c-btn${primary ? ' is-primary' : ''}" data-s="${s}">${esc(label)}</button>`

/** After the file is resolved: say so, and offer the next conflicted file. */
const showDone = async (how: string): Promise<void> => {
  finished = true
  draft.hideAside()
  const info = await request('git.conflicts', { repo: stub.repo }).catch(() => null)
  const left = info?.files.length ?? 0
  showState(
    `${stub.path} is resolved`,
    left
      ? `${how} ${plural(left, 'conflicted file')} left. You can close this tab.`
      : `${how} No conflicts left: finish the operation from the Git panel. You can close this tab.`,
    left ? button('next', `Open next: ${info?.files[0].path}`, true) : '',
  )
}

/** Git takes longer than a request may, such as a filter that is slow on this file. */
const sayLate = (stopHint: string): void => {
  const detail = ['This tab says when it is done.', stopHint].filter(Boolean).join('\n')
  toast('Git is still resolving the file', detail, { kind: 'warn', timeout: 10_000 })
}

/** Runs a write once at a time. The tab keeps its content until the write has succeeded. */
const settle = async (
  write: (conflict: ConflictData) => Promise<unknown>,
  done: string,
  failed: string,
): Promise<boolean> => {
  if (writing || !shown) return false
  writing = true
  try {
    await write(shown)
    await showDone(done)
    return true
  } catch (err) {
    toastError(failed, err)
    await followConflict()
    return false
  } finally {
    writing = false
  }
}

const acceptSide = (side: MergeSide): Promise<boolean> =>
  settle(
    ({ stamp }) =>
      sendWrite({ repo: stub.repo, op: 'resolveSide', paths: [stub.path], side, stamp }, sayLate),
    `Accepted ${side === 'ours' ? 'yours' : 'theirs'}.`,
    'Could not resolve the file',
  )

const host = {
  apply: (content: string): Promise<boolean> =>
    settle(
      (conflict) => saveResult(stub.repo, conflict, content, sayLate),
      'Saved the Result and marked it resolved.',
      'Could not save the Result',
    ),
  acceptSide,
  confirm: async (title: string, message: string, ok: string): Promise<boolean> =>
    !!(await ask({ title, message, ok })),
  choose: async (
    title: string,
    message: string,
    choices: { value: string; label: string; hint?: string }[],
  ): Promise<string | null> =>
    (await ask({ title, message, choices, ok: 'Continue' }))?.choice ?? null,
}

const WHY = {
  binary: 'is binary or not UTF-8 text',
  large: 'is too large to merge by lines',
  structural: 'was deleted on one side',
}

const byLines = (data: ConflictData): boolean => !data.whole && data.deleted !== 'both'

const open = (info: ConflictInfo, data: ConflictData): void => {
  shown = data
  finished = false
  const resumed = draft.resume()
  draft.paint()
  $('.js-ours').textContent = info.oursLabel
  $('.js-theirs').textContent = info.theirsLabel
  if (data.deleted === 'both')
    return showState(
      'Both sides deleted this file',
      'Keep it deleted to resolve the conflict.',
      button('ours', 'Keep Deleted', true),
    )
  if (data.whole)
    return showState(
      `This file ${WHY[data.whole]}`,
      `Keep one side for the whole file. Yours: ${info.oursLabel}. Theirs: ${info.theirsLabel}.`,
      button('ours', 'Accept Yours') + button('theirs', 'Accept Theirs'),
    )
  $('#state').hidden = true
  $('#editor').hidden = false
  $('.js-stale').hidden = true
  $('.p-merge').classList.remove('is-state')
  editor?.destroy()
  editor = mountMergeEditor($('.p-merge'), data, host, resumed)
  draft.paint()
}

/** Reads the conflict and shows it; void as soon as `ticket` is not the newest load any more. */
const load = async (ticket: number, replaceWork: boolean): Promise<void> => {
  const [info, read] = await Promise.all([
    request('git.conflicts', { repo: stub.repo }),
    loadConflict(stub.repo, stub.path).then(
      (data) => ({ data }),
      (error: unknown) => ({ error }),
    ),
  ])
  if (ticket !== loads) return
  if (!replaceWork && editor?.dirty()) return followConflict()
  // Only the list tells that the conflict is gone; any other failure to read it is shown as it is.
  const listed = info.files.some((f) => f.path === stub.path)
  if (listed && 'error' in read) throw read.error
  const data = listed && 'data' in read ? read.data : null
  await draft.find(data && byLines(data) ? data.stamp : null, replaceWork)
  if (ticket !== loads) return
  if (!replaceWork && editor?.dirty()) return followConflict()
  if (data) return open(info, data)
  shown = null
  showState(
    `${stub.path} is not in conflict`,
    'It was resolved, or the operation was finished or aborted. You can close this tab.',
  )
  draft.paint()
}

const UNREADABLE = 'Could not read the conflict'

/**
 * Loads the conflict, or says why that failed. Unless `replaceWork`, what the person merged while it was
 * being read stays on screen. After a failure it always does: there is nothing to put in its place.
 */
const loadOrExplain = async (replaceWork = true): Promise<void> => {
  const ticket = ++loads
  try {
    await load(ticket, replaceWork)
  } catch (err) {
    if (ticket !== loads) return
    if (!editor?.dirty())
      return showState(UNREADABLE, errorText(err), button('reload', 'Try Again', true))
    toastError(UNREADABLE, err)
    await followConflict()
  }
}

const STALE = {
  changed: 'changed after this tab opened, so this Result cannot be saved over it.',
  gone: 'was resolved outside this editor, so this Result cannot be saved.',
}

/**
 * Compares the conflict on screen with the one the file has now. Without work to lose the tab shows
 * the new one; otherwise the Result stays, under a notice with a way to copy it out and reload. A tab
 * that is done with its conflict starts over when the file gets another, as a rebase may give it.
 */
const followConflict = async (): Promise<void> => {
  const before = shown
  const wasFinished = finished
  const now = await request('git.conflictStamp', { repo: stub.repo, path: stub.path }).catch(
    () => null,
  )
  if (!now || finished !== wasFinished || shown !== before) return
  if (!before || finished) return now.stamp ? loadOrExplain(false) : undefined
  const stale = now.stamp !== before.stamp
  if (stale && !editor?.dirty()) return loadOrExplain(false)
  $('.js-stale_text').textContent = `${stub.path} ${now.stamp ? STALE.changed : STALE.gone}`
  $('.js-stale').hidden = !stale
}

/** Loads the conflict again; what was merged in the tab goes only when the person agrees. */
const reload = async (): Promise<void> => {
  const agreed =
    !editor?.dirty() ||
    (await ask({
      title: 'Reload the conflict?',
      message: 'What you merged in this tab is dropped. Copy the Result first if you need it.',
      ok: 'Reload',
      danger: true,
    }))
  if (agreed) await loadOrExplain()
}

/** Throws away the other draft of the file, or what is merged in this one so far. */
const discardDraft = async (): Promise<void> => {
  const agreed = await ask({
    title: 'Discard the draft?',
    message: 'What you merged is dropped. The file itself stays as it is.',
    ok: 'Discard',
    danger: true,
  })
  if (!agreed) return
  if (draft.aside()) draft.dropAside()
  else await loadOrExplain()
}

/** The buttons of the message card and of the notices above the editor. */
const onButton = async (e: MouseEvent): Promise<void> => {
  const b = closest(e, '[data-s]')
  if (!b) return
  const s = b.dataset.s
  if (s === 'ours' || s === 'theirs') return void acceptSide(s)
  if (s === 'copy') return void (editor && copyText(editor.text()))
  if (s === 'reload') return reload()
  if (s === 'copyDraft') return void copyText(draft.aside()?.text ?? '')
  if (s === 'discardDraft') return discardDraft()
  if (s === 'next') {
    const info = await request('git.conflicts', { repo: stub.repo }).catch(() => null)
    const next = info?.files[0]
    if (next)
      await request('merge.open', { repo: stub.repo, path: next.path }).catch((err) =>
        toastError('Could not open the next conflict', err),
      )
  }
}

/** The conflict may have been resolved, or replaced, elsewhere (the panel, a terminal). */
const watchRepo = (): void => {
  // A write of this tab reports the change too, before its own answer is here.
  const follow = (): void => void (writing || followConflict())
  orca.plugin.on('repo.changed', (p) => {
    if (p?.repo === stub.repo) follow()
  })
  // Opening the file from the panel again only brings this tab to the front.
  addEventListener('focus', follow)
}

const init = async (): Promise<void> => {
  applyIcons()
  initTooltips()
  for (const place of ['#state', '.js-stale', '.js-draft'])
    $(place).addEventListener('click', (e) => void onButton(e))
  const doc = await orca.document?.get()
  const parsed = doc?.content.kind === 'text' ? parseStub(doc.content.text) : null
  if (!parsed)
    return showState(
      'Not a merge file',
      'Open conflicts from the Git Trace panel: Changes, then Merge… on a conflicted file.',
    )
  stub = parsed
  $('.js-path').textContent = stub.path
  $('.js-path').title = `${stub.repo}/${stub.path}`
  document.title = `Merge ${stub.path}`
  draft = createMergeDraft(stub.path, unsavedWork)
  watchRepo()
  watchJobs()
  await loadOrExplain()
  addEventListener('beforeunload', (e) => {
    if (editor?.dirty() && !finished) e.preventDefault()
  })
}

void init()
