// The three-way merge editor: Yours · Result · Theirs in columns that scroll together, » « to take a
// side, × to ignore it, typing in the Result, F7 to the next conflict and Ctrl/Cmd+Z to undo a decision.
import type { ConflictData } from '#src/modules/conflicts/conflicts.types.ts'
import { $, $$, closest } from '../../../core/ui/dom.utils.ts'
import { plural } from '../../../core/ui/format.utils.ts'
import {
  applyNonConflicting,
  buildRegions,
  counts,
  createMerge,
  hasConflictMarkers,
  ignore,
  isResolved,
  type Merge,
  type MergeSide,
  nextOpen,
  type RegionState,
  resultText,
  setManual,
  splitLines,
  take,
} from './merge-model.ts'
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

type Snapshot = { regions: Merge['regions']; state: RegionState[] }

export const mountMergeEditor = (root: HTMLElement, data: ConflictData, host: MergeEditorHost) => {
  let m = createMerge(buildRegions(data.base ?? '', data.ours ?? '', data.theirs ?? ''))
  const eol = /\r\n/.test(data.ours ?? '') ? '\r\n' : '\n'
  const initial = resultText(m)
  const history: Snapshot[] = []
  let cursor = -1
  let typing = -1

  const col = (name: string): HTMLElement => $(`[data-col="${name}"]`, root)
  const scrollers = (): HTMLElement[] => $$('[data-col]', root)

  const snapshot = (): void => {
    history.push(structuredClone({ regions: m.regions, state: m.state }))
    if (history.length > 200) history.shift()
  }

  const renumber = (): void => {
    const nums = resultNumbers(m)
    $$('[data-col="result"] .p-merge_no', root).forEach((el, i) => (el.textContent = nums[i]))
  }

  const updateCount = (): void => {
    const c = counts(m)
    const parts = [c.conflicts ? `${plural(c.conflicts, 'conflict')} left` : 'No conflicts left']
    if (c.changes) parts.push(plural(c.changes, 'change'))
    const el = $('.js-count', root)
    el.textContent = parts.join(' · ')
    el.classList.toggle('is-ok', !c.conflicts && !c.changes)
    $<HTMLButtonElement>('[data-m="nonConflicting"]', root).disabled = !c.changes
  }

  const renderAll = (): void => {
    const tops = scrollers().map((s) => [s.scrollTop, s.scrollLeft])
    col('ours').innerHTML = sideColumnHtml(m, 'ours')
    col('gl').innerHTML = gutterColumnHtml(m, 'ours')
    col('result').innerHTML = resultColumnHtml(m)
    col('gr').innerHTML = gutterColumnHtml(m, 'theirs')
    col('theirs').innerHTML = sideColumnHtml(m, 'theirs')
    scrollers().forEach((s, k) => ([s.scrollTop, s.scrollLeft] = tops[k] ?? [0, 0]))
    renumber()
    markCursor()
    updateCount()
  }

  /** Redraws region i in every column; the Result cell is kept while it holds the caret. */
  const renderRegion = (i: number, keepResult = false): void => {
    const h = `${regionLines(m, i) * MERGE_LH}px`
    const cls = regionClass(m, i)
    const fresh = document.createElement('div')
    for (const name of ['ours', 'gl', 'result', 'gr', 'theirs']) {
      const old = col(name).querySelector<HTMLElement>(`:scope > [data-i="${i}"]`)
      if (!old) continue
      if (name === 'result' && keepResult) {
        old.className = `p-merge_cell ${cls}`
        old.style.height = h
        continue
      }
      fresh.innerHTML =
        name === 'ours' || name === 'theirs'
          ? sideCellHtml(m, i, name)
          : name === 'result'
            ? resultCellHtml(m, i)
            : gutterCellHtml(m, i, name === 'gl' ? 'ours' : 'theirs')
      if (fresh.firstElementChild) old.replaceWith(fresh.firstElementChild)
    }
    renumber()
    markCursor()
    updateCount()
  }

  const regionTop = (i: number): number => {
    let top = 0
    for (let k = 0; k < i; k++) top += regionLines(m, k) * MERGE_LH
    return top
  }

  const markCursor = (): void => {
    for (const el of $$('.p-merge_cell.is-cursor', root)) el.classList.remove('is-cursor')
    if (cursor >= 0)
      for (const el of $$(`.p-merge_cell[data-i="${cursor}"]`, root)) el.classList.add('is-cursor')
  }

  const go = (dir: 1 | -1): void => {
    const next = nextOpen(m, cursor, dir)
    if (next < 0) return
    cursor = next
    const view = col('result').clientHeight
    const top = Math.max(0, regionTop(next) - (view - regionLines(m, next) * MERGE_LH) / 2)
    for (const s of scrollers()) s.scrollTop = top
    markCursor()
  }

  const decide = (fn: () => void, i?: number): void => {
    snapshot()
    fn()
    if (i === undefined) renderAll()
    else renderRegion(i)
  }

  const undo = (): void => {
    const s = history.pop()
    if (!s) return
    m = { regions: s.regions, state: s.state }
    renderAll()
  }

  const onInput = (e: Event): void => {
    const cell = closest(e, '.p-merge_res')
    if (!cell) return
    const i = Number(cell.dataset.i)
    // One undo step per region edited, not per key.
    if (typing !== i) snapshot()
    typing = i
    setManual(m, i, readResultCell(m, i, cell.innerText, eol))
    renderRegion(i, true)
  }

  const apply = async (): Promise<void> => {
    const c = counts(m)
    if (c.changes) {
      const choice = await host.choose(
        `${plural(c.changes, 'change')} not applied`,
        'These were made on only one side and do not conflict.',
        [
          { value: 'include', label: 'Apply them too', hint: 'Recommended' },
          { value: 'leave', label: 'Leave them out', hint: 'Those parts keep the base text' },
        ],
      )
      if (!choice) return
      if (choice === 'include') decide(() => applyNonConflicting(m))
    }
    const content = resultText(m)
    const left = counts(m).conflicts
    if (
      left &&
      !(await host.confirm(
        `${plural(left, 'conflict')} not resolved`,
        'Save anyway? Unresolved parts keep the base text.',
        'Save anyway',
      ))
    )
      return
    if (
      !left &&
      hasConflictMarkers(content) &&
      !(await host.confirm(
        'The result still has conflict markers',
        'Save it anyway?',
        'Save anyway',
      ))
    )
      return
    await host.apply(content)
  }

  const onClick = (e: MouseEvent): void => {
    const b = closest(e, 'button')
    if (!b) {
      const cell = closest(e, '.p-merge_cell.is-chunk')
      if (cell) {
        cursor = Number(cell.dataset.i)
        markCursor()
      }
      return
    }
    const i = Number(b.dataset.i)
    if (b.dataset.take) return decide(() => take(m, i, b.dataset.take as MergeSide), i)
    if (b.dataset.ign) return decide(() => ignore(m, i, b.dataset.ign as MergeSide), i)
    const a = b.dataset.m
    if (a === 'prev') go(-1)
    else if (a === 'next') go(1)
    else if (a === 'nonConflicting') decide(() => applyNonConflicting(m))
    else if (a === 'useCurrent') {
      decide(() => (m = createMerge([{ type: 'equal', lines: splitLines(data.current ?? '') }])))
      $('.js-warn', root).hidden = true
    } else if (a === 'reset')
      decide(
        () => (m = createMerge(buildRegions(data.base ?? '', data.ours ?? '', data.theirs ?? ''))),
      )
    else if (a === 'ours' || a === 'theirs') void host.acceptSide(a)
    else if (a === 'apply') void apply()
  }

  /** The columns scroll together vertically; each keeps its own sideways scroll. */
  const syncScroll = (e: Event): void => {
    const top = (e.target as HTMLElement).scrollTop
    for (const s of scrollers()) if (s.scrollTop !== top) s.scrollTop = top
  }

  const onKey = (e: KeyboardEvent): void => {
    if (document.querySelector('.p-modal:not([hidden])')) return
    if (e.key === 'F7') {
      e.preventDefault()
      go(e.shiftKey ? -1 : 1)
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      void apply()
    } else if (
      (e.ctrlKey || e.metaKey) &&
      !e.shiftKey &&
      e.key.toLowerCase() === 'z' &&
      !closest(e, '.p-merge_res')
    ) {
      e.preventDefault()
      undo()
    }
  }

  const edited =
    data.current !== null && !hasConflictMarkers(data.current) && data.current !== initial
  $('.js-warn', root).hidden = !edited
  root.addEventListener('click', onClick)
  root.addEventListener('input', onInput)
  root.addEventListener('focusout', () => (typing = -1))
  for (const s of scrollers()) s.addEventListener('scroll', syncScroll, { passive: true })
  document.addEventListener('keydown', onKey, true)
  renderAll()
  // Start at the first real conflict; one-sided changes can wait for "Apply non-conflicting".
  requestAnimationFrame(() => go(1))

  return {
    /** True when the person changed something since the editor opened. */
    dirty: (): boolean => history.length > 0 || resultText(m) !== initial,
    resolvedAll: (): boolean => m.regions.every((_, i) => isResolved(m, i)),
    destroy: (): void => {
      document.removeEventListener('keydown', onKey, true)
      root.removeEventListener('click', onClick)
      root.removeEventListener('input', onInput)
    },
  }
}
