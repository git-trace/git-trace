// The unfinished merge of a tab as a draft, for a host that can keep one (VS Code; Orca has none). The
// host saves the draft in place of the file, which only Apply writes. A draft goes back into the editor
// only for the very conflict it was made for; after that it can be copied out or thrown away.
import type { Merge } from './merge-model.ts'
import { $ } from '../../../core/ui/dom.utils.ts'

/** What was merged, and the conflict (its stamp) it was merged for. */
export type MergeWork = { stamp: string; merge: Merge; text: string }

/** `aside`: work for an earlier conflict of the file, kept while a later one is being merged. */
export type MergeDraft = { v: 1; work: MergeWork; aside: MergeWork | null }

/** What the host adds to `orca` when it keeps drafts. */
export type DraftHost = {
  read: () => Promise<unknown>
  /** Asks `current` for the draft after each step of the person; null means there is none. */
  keep: (current: () => MergeDraft | null) => void
  onSaved: (listener: () => void) => void
}

const isWork = (value: unknown): value is MergeWork => {
  const { stamp, text, merge } = (value ?? {}) as Partial<MergeWork>
  return (
    typeof stamp === 'string' &&
    typeof text === 'string' &&
    Array.isArray(merge?.segments) &&
    Array.isArray(merge.decisions)
  )
}

const asDraft = (value: unknown): MergeDraft | null => {
  const draft = value as Partial<MergeDraft> | null
  if (draft?.v !== 1 || !isWork(draft.work)) return null
  return { v: 1, work: draft.work, aside: isWork(draft.aside) ? draft.aside : null }
}

/** `workOf`: what the editor holds now, or null while there is nothing to lose. */
export const createMergeDraft = (path: string, workOf: () => MergeWork | null) => {
  const host = (orca as unknown as { mergeDraft?: DraftHost }).mergeDraft
  /** The draft the tab was opened with, until the conflict has been read. */
  let unread: MergeDraft | null = null
  let aside: MergeWork | null = null
  /** The host has the work on screen: it was saved, or came from there. */
  let kept = false

  const paint = (): void => {
    const strip = $('.js-draft')
    strip.hidden = !aside && !(kept && workOf())
    $('.js-draft_copy').hidden = !aside
    $('.js-draft_text').textContent = aside
      ? `A draft of an earlier conflict in ${path} is still here. It does not fit this one.`
      : `Your merge is kept as a draft. ${path} is not written until you press Apply.`
  }

  const current = (): MergeDraft | null => {
    paint()
    if (unread) return unread
    const work = workOf()
    if (work) return { v: 1, work, aside }
    return aside && { v: 1, work: aside, aside: null }
  }

  return {
    load: async (): Promise<void> => {
      unread = asDraft(await host?.read().catch(() => null))
      host?.keep(current)
      host?.onSaved(() => {
        kept = true
        paint()
      })
    },
    /** The merge to go on with for the conflict `stamp` (null: there is none to merge by lines). */
    resume: (stamp: string | null): Merge | undefined => {
      const draft = unread
      unread = null
      const fits = draft !== null && draft.work.stamp === stamp
      if (draft) aside = fits ? draft.aside : draft.work
      kept = fits
      paint()
      return fits ? draft.work.merge : undefined
    },
    paint,
    aside: () => aside,
    /** Lets go of the draft of the earlier conflict. */
    dropAside: (): void => {
      aside = null
      paint()
    },
  }
}
