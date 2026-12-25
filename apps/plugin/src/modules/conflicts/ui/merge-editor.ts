// The three-way merge editor view: Yours, Result and Theirs in columns that scroll together, » « to take
// a side, × to skip it, typing in the Result, F7 to jump between open changes, Ctrl/Cmd+Z to undo a
// decision and Ctrl/Cmd+Enter to save. State lives in the session; this file paints it and wires events.
import type { ConflictData } from '#src/modules/conflicts/conflicts.types.ts'
import { $, $$, closest } from '../../../core/ui/dom.utils.ts'
import { plural } from '../../../core/ui/format.utils.ts'
import {
  hasConflictMarkers,
  mergedText,
  remaining,
  seekOpen,
  skipSide,
  useOneSided,
  useSide,
  type Merge,
  type MergeSide,
} from './merge-model.ts'
import { columnColors, mergeLanguage, type MergeColumn } from './merge-colors.ts'
import { createMergeSession } from './merge-session.ts'
import {
  gutterCellHtml,
  gutterColumnHtml,
  MERGE_LH,
  readResultCell,
  regionClass,
  regionLines,
  resultCellHtml,
  resultColumnHtml,
  resultNumbers,
  sideCellHtml,
  sideColumnHtml,
  type SegmentColors,
} from './merge-render.ts'

export type MergeEditorHost = {
  /** Writes the Result; resolves true when the file is resolved. */
  apply: (content: string) => Promise<boolean>
  acceptSide: (side: MergeSide) => Promise<boolean>
  confirm: (title: string, message: string, ok: string) => Promise<boolean>
  choose: (
    title: string,
    message: string,
    choices: { value: string; label: string; hint?: string }[],
  ) => Promise<string | null>
}

const option = (value: string, label: string, hint: string) => ({ value, label, hint })

/** Column names in screen order: Yours, its gutter, Result, Theirs' gutter, Theirs. */
const COLUMNS = ['ours', 'gl', 'result', 'gr', 'theirs'] as const
type Column = (typeof COLUMNS)[number]

/** Colour source of each coloured column. */
type Tint = Record<MergeColumn, SegmentColors>

const paintCell = (m: Merge, column: Column, i: number, tint: Tint): string => {
  switch (column) {
    case 'ours':
    case 'theirs':
      return sideCellHtml(m, i, column, undefined, tint[column](i))
    case 'result':
      return resultCellHtml(m, i, tint.result(i))
    case 'gl':
      return gutterCellHtml(m, i, 'ours')
    case 'gr':
      return gutterCellHtml(m, i, 'theirs')
  }
}

/** `resumed`: a merge of this conflict to go on with, from a draft. */
export const mountMergeEditor = (
  root: HTMLElement,
  data: ConflictData,
  host: MergeEditorHost,
  resumed?: Merge,
) => {
  const session = createMergeSession(data, resumed)
  const lang = mergeLanguage(data.path)
  // Yours and Theirs keep their text for the whole session; the Result is coloured again whenever a
  // decision rebuilds a cell, never while the person types in it.
  const tintOf = (m: Merge): Tint => ({
    ours: columnColors(m, 'ours', lang),
    theirs: columnColors(m, 'theirs', lang),
    result: columnColors(m, 'result', lang),
  })
  let tint = tintOf(session.current())
  let cursor = -1

  const column = (name: Column): HTMLElement => $(`[data-col="${name}"]`, root)
  const scrollers = (): HTMLElement[] => $$('[data-col]', root)

  const showNumbers = (): void => {
    const numbers = resultNumbers(session.current())
    $$('[data-col="result"] .p-merge_no', root).forEach((gutter, i) => {
      gutter.textContent = numbers[i]
    })
  }

  const showCount = (): void => {
    const left = remaining(session.current())
    const label = $('.js-count', root)
    const parts = [
      left.conflicts ? `${plural(left.conflicts, 'conflict')} left` : 'No conflicts left',
    ]
    if (left.changes) parts.push(plural(left.changes, 'change'))
    label.textContent = parts.join(' · ')
    label.classList.toggle('is-ok', left.conflicts === 0 && left.changes === 0)
    $<HTMLButtonElement>('[data-m="nonConflicting"]', root).disabled = left.changes === 0
  }

  const markCursor = (): void => {
    $$('.p-merge_cell.is-cursor', root).forEach((c) => c.classList.remove('is-cursor'))
    if (cursor < 0) return
    $$(`.p-merge_cell[data-i="${cursor}"]`, root).forEach((c) => c.classList.add('is-cursor'))
  }

  const paintAll = (): void => {
    const m = session.current()
    tint = tintOf(m)
    const offsets = scrollers().map((s) => ({ top: s.scrollTop, left: s.scrollLeft }))
    column('ours').innerHTML = sideColumnHtml(m, 'ours', tint.ours)
    column('gl').innerHTML = gutterColumnHtml(m, 'ours')
    column('result').innerHTML = resultColumnHtml(m, tint.result)
    column('gr').innerHTML = gutterColumnHtml(m, 'theirs')
    column('theirs').innerHTML = sideColumnHtml(m, 'theirs', tint.theirs)
    scrollers().forEach((s, k) => {
      s.scrollTop = offsets[k]?.top ?? 0
      s.scrollLeft = offsets[k]?.left ?? 0
    })
    showNumbers()
    markCursor()
    showCount()
  }

  /** Redraws one segment in every column. A Result cell that holds the caret is only restyled. */
  const paintSegment = (i: number, keepResult = false): void => {
    const m = session.current()
    const height = `${regionLines(m, i) * MERGE_LH}px`
    if (!keepResult) tint.result = columnColors(m, 'result', lang)
    const scratch = document.createElement('div')
    for (const name of COLUMNS) {
      const old = column(name).querySelector<HTMLElement>(`:scope > [data-i="${i}"]`)
      if (!old) continue
      if (name === 'result' && keepResult) {
        old.className = `p-merge_cell ${regionClass(m, i)}`
        old.style.height = height
        continue
      }
      scratch.innerHTML = paintCell(m, name, i, tint)
      if (scratch.firstElementChild) old.replaceWith(scratch.firstElementChild)
    }
    showNumbers()
    markCursor()
    showCount()
  }

  /** Applies one decision; `i` limits the redraw to that segment. */
  const decide = (change: (m: Merge) => void, i?: number): void => {
    session.decide(change)
    if (i === undefined) paintAll()
    else paintSegment(i)
  }

  const topOfSegment = (i: number): number => {
    const m = session.current()
    let px = 0
    for (let k = 0; k < i; k++) px += regionLines(m, k) * MERGE_LH
    return px
  }

  const jump = (step: 1 | -1): void => {
    const m = session.current()
    const target = seekOpen(m, cursor, step)
    if (target < 0) return
    cursor = target
    const spare = column('result').clientHeight - regionLines(m, target) * MERGE_LH
    const top = Math.max(0, topOfSegment(target) - spare / 2)
    scrollers().forEach((s) => {
      s.scrollTop = top
    })
    markCursor()
  }

  const undo = (): void => {
    if (session.undo()) paintAll()
  }

  /** One-sided changes are offered before saving; false when the person backed out. */
  const settleOneSided = async (): Promise<boolean> => {
    const { changes } = remaining(session.current())
    if (!changes) return true
    const choice = await host.choose(
      `${plural(changes, 'change')} not applied`,
      'These were made on only one side and do not conflict.',
      [
        option('include', 'Apply them too', 'Recommended'),
        option('leave', 'Leave them out', 'Those parts keep the base text'),
      ],
    )
    if (!choice) return false
    if (choice === 'include') decide(useOneSided)
    return true
  }

  /** Asks before saving a Result that is knowingly unfinished; false when the person backed out. */
  const confirmUnfinished = (text: string): Promise<boolean> | boolean => {
    const { conflicts } = remaining(session.current())
    if (conflicts)
      return host.confirm(
        `${plural(conflicts, 'conflict')} not resolved`,
        'Save anyway? Unresolved parts keep the base text.',
        'Save anyway',
      )
    if (hasConflictMarkers(text))
      return host.confirm('The result still has conflict markers', 'Save it anyway?', 'Save anyway')
    return true
  }

  const save = async (): Promise<void> => {
    if (!(await settleOneSided())) return
    const text = mergedText(session.current())
    if (!(await confirmUnfinished(text))) return
    await host.apply(text)
  }

  const onInput = (e: Event): void => {
    const cell = closest(e, '.p-merge_res')
    if (!cell) return
    const at = Number(cell.dataset.i)
    session.type(at, readResultCell(session.current(), at, cell.innerText, session.eol))
    paintSegment(at, true)
  }

  const toolbar: Record<string, () => void> = {
    prev: () => jump(-1),
    next: () => jump(1),
    nonConflicting: () => decide(useOneSided),
    useCurrent: () => {
      session.adoptWorkingCopy()
      paintAll()
      $('.js-warn', root).hidden = true
    },
    reset: () => {
      session.restart()
      paintAll()
    },
    ours: () => void host.acceptSide('ours'),
    theirs: () => void host.acceptSide('theirs'),
    apply: () => void save(),
  }

  const onClick = (e: MouseEvent): void => {
    const button = closest(e, 'button')
    if (!button) {
      const cell = closest(e, '.p-merge_cell.is-chunk')
      if (cell) {
        cursor = Number(cell.dataset.i)
        markCursor()
      }
      return
    }
    const i = Number(button.dataset.i)
    const { take, ign, m: action } = button.dataset
    if (take) decide((m) => useSide(m, i, take as MergeSide), i)
    else if (ign) decide((m) => skipSide(m, i, ign as MergeSide), i)
    else if (action) toolbar[action]?.()
  }

  /** Columns scroll together vertically and each keeps its own horizontal position. */
  const onScroll = (e: Event): void => {
    const top = (e.target as HTMLElement).scrollTop
    scrollers().forEach((s) => {
      if (s.scrollTop !== top) s.scrollTop = top
    })
  }

  const onKey = (e: KeyboardEvent): void => {
    if (document.querySelector('.p-modal:not([hidden])')) return
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    const typingInResult = closest(e, '.p-merge_res') !== null
    // Each shortcut swallows the key; Ctrl/Cmd+Z in the Result stays with the browser's own undo.
    if (key === 'f7') jump(e.shiftKey ? -1 : 1)
    else if (mod && key === 'enter') void save()
    else if (mod && key === 'z' && !e.shiftKey && !typingInResult) undo()
    else return
    e.preventDefault()
  }

  const listenForKeys = (on: boolean): void => {
    if (on) document.addEventListener('keydown', onKey, true)
    else document.removeEventListener('keydown', onKey, true)
  }

  const onFocusOut = (): void => session.stopTyping()

  // The working file was edited after the conflict appeared (and is not just markers): say so.
  const onDisk = data.current
  const workingEdited =
    onDisk !== null && onDisk !== mergedText(session.current()) && !hasConflictMarkers(onDisk)
  $('.js-warn', root).hidden = !workingEdited

  root.addEventListener('click', onClick)
  root.addEventListener('input', onInput)
  root.addEventListener('focusout', onFocusOut)
  scrollers().forEach((s) => s.addEventListener('scroll', onScroll, { passive: true }))
  listenForKeys(true)
  paintAll()
  // Start on the first real conflict; one-sided changes can wait for "Apply non-conflicting".
  requestAnimationFrame(() => jump(1))

  return {
    /** True when the person changed something since the editor opened. */
    dirty: (): boolean => session.isDirty(),
    /** The merge as it stands, for a draft. */
    merge: (): Merge => session.current(),
    /** The Result as it stands, unresolved parts included as base text. */
    text: (): string => mergedText(session.current()),
    resolvedAll: (): boolean => session.allSettled(),
    destroy: (): void => {
      listenForKeys(false)
      root.removeEventListener('click', onClick)
      root.removeEventListener('input', onInput)
      root.removeEventListener('focusout', onFocusOut)
      scrollers().forEach((s) => s.removeEventListener('scroll', onScroll))
    },
  }
}
