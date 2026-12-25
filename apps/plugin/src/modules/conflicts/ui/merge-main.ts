// Merge editor tab entry: reads the stub Orca opened (repository and path), loads the conflict from the
// worker, and shows the three-way editor, a whole-file choice, or what happened to the conflict.
import type {
  ConflictData,
  ConflictInfo,
  MergeStub,
} from '#src/modules/conflicts/conflicts.types.ts'
import { $, applyIcons, closest } from '../../../core/ui/dom.utils.ts'
import { initTooltips } from '../../../core/ui/tooltip.ts'
import { esc, plural } from '../../../core/ui/format.utils.ts'
import type { MergeSide } from '#src/modules/conflicts/ui/merge-model.ts'
import { mountMergeEditor } from './merge-editor.ts'
import { ask, toastError } from '../../../core/ui/overlay.ts'
import { errorText, request } from '../../../core/ui/request.service.ts'
import { loadConflict, saveResult } from './merge-transfer.service.ts'

let stub: MergeStub
let editor: ReturnType<typeof mountMergeEditor> | null = null
let finished = false
let saving = false

const parseStub = (text: string): MergeStub | null => {
  try {
    const s = JSON.parse(text) as MergeStub
    return s?.v === 1 && typeof s.repo === 'string' && typeof s.path === 'string' ? s : null
  } catch {
    return null
  }
}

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

const acceptSide = async (side: MergeSide): Promise<boolean> => {
  try {
    await request('git.action', { repo: stub.repo, op: 'resolveSide', paths: [stub.path], side })
    await showDone(`Accepted ${side === 'ours' ? 'yours' : 'theirs'}.`)
    return true
  } catch (err) {
    toastError('Could not resolve the file', err)
    return false
  }
}

const host = {
  /** The editor keeps its content until the save has succeeded, so a failed one can be repeated. */
  apply: async (content: string): Promise<boolean> => {
    if (saving) return false
    saving = true
    try {
      await saveResult(stub.repo, stub.path, content)
      await showDone('Saved the Result and marked it resolved.')
      return true
    } catch (err) {
      toastError('Could not save the Result', err)
      return false
    } finally {
      saving = false
    }
  },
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

const open = (info: ConflictInfo, data: ConflictData): void => {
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
  $('.p-merge').classList.remove('is-state')
  editor = mountMergeEditor($('.p-merge'), data, host)
}

const load = async (): Promise<void> => {
  const [info, read] = await Promise.all([
    request('git.conflicts', { repo: stub.repo }),
    loadConflict(stub.repo, stub.path).then(
      (data) => ({ data }),
      (error: unknown) => ({ error }),
    ),
  ])
  // Only the list tells that the conflict is gone; any other failure to read it is shown as it is.
  if (!info.files.some((f) => f.path === stub.path))
    return showState(
      `${stub.path} is not in conflict`,
      'It was resolved, or the operation was finished or aborted. You can close this tab.',
    )
  if ('error' in read) throw read.error
  open(info, read.data)
}

const onState = async (e: MouseEvent): Promise<void> => {
  const b = closest(e, '[data-s]')
  if (!b) return
  const s = b.dataset.s
  if (s === 'ours' || s === 'theirs') return void acceptSide(s)
  if (s === 'next') {
    const info = await request('git.conflicts', { repo: stub.repo }).catch(() => null)
    const next = info?.files[0]
    if (next)
      await request('merge.open', { repo: stub.repo, path: next.path }).catch((err) =>
        toastError('Could not open the next conflict', err),
      )
  }
}

/** The conflict resolved elsewhere (the panel, a terminal) while this tab was open. */
const watchRepo = (): void => {
  orca.plugin.on('repo.changed', async (p) => {
    if (p?.repo !== stub.repo || finished) return
    const info = await request('git.conflicts', { repo: stub.repo }).catch(() => null)
    if (info && !info.files.some((f) => f.path === stub.path)) {
      finished = true
      showState(
        `${stub.path} was resolved outside this editor`,
        'Its conflict is gone, so there is nothing to merge here. You can close this tab.',
      )
    }
  })
}

const init = async (): Promise<void> => {
  applyIcons()
  initTooltips()
  $('#state').addEventListener('click', (e) => void onState(e))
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
  watchRepo()
  try {
    await load()
  } catch (err) {
    showState('Could not read the conflict', errorText(err))
  }
  addEventListener('beforeunload', (e) => {
    if (editor?.dirty() && !finished) e.preventDefault()
  })
}

void init()
