// The unfinished merge of a tab as a draft, for a host that can keep one (VS Code; Orca has none). The
// host saves the draft in place of the file, which only Apply writes. Each conflict has a draft of its
// own, which goes back into the editor; the draft of another conflict can only be copied out.
import type { Merge } from './merge-model.ts'
import { $ } from '../../../core/ui/dom.utils.ts'

/** What was merged, and the conflict (its stamp) it was merged for. */
export type MergeWork = { v: 1; stamp: string; merge: Merge; text: string }

/** What the host adds to `orca` when it keeps drafts. */
export type DraftHost = {
  /** The draft of the conflict `stamp`, and the newest one of the file's other drafts. */
  find: (stamp: string | null) => Promise<{ own: unknown; aside: unknown }>
  dropAside: () => Promise<unknown>
  /** Asks `current` for the draft after each step of the person; null means there is none. */
  keep: (current: () => MergeWork | null) => void
  onSaved: (listener: () => void) => void
}

const asWork = (value: unknown): MergeWork | null => {
  const { v, stamp, text, merge } = (value ?? {}) as Partial<MergeWork>
  const known =
    v === 1 &&
    typeof stamp === 'string' &&
    typeof text === 'string' &&
    Array.isArray(merge?.segments) &&
    Array.isArray(merge.decisions)
  return known ? (value as MergeWork) : null
}

/** `workOf`: what the editor holds now, or null while there is nothing to lose. */
export const createMergeDraft = (path: string, workOf: () => MergeWork | null) => {
  const host = (orca as unknown as { mergeDraft?: DraftHost }).mergeDraft
  let own: MergeWork | null = null
  let aside: MergeWork | null = null
  /** The host has the work on screen: it was saved, or came from there. */
  let kept = false
  let dropping = false

  const paint = (): void => {
    const strip = $('.js-draft')
    strip.hidden = !aside && !(kept && workOf())
    $('.js-draft_copy').hidden = !aside
    $('.js-draft_text').textContent = aside
      ? `There is another draft of ${path}, from an earlier conflict or another window. It can only be copied out.`
      : `Your merge is kept as a draft. ${path} is not written until you press Apply.`
  }

  const hideAside = (): void => {
    aside = null
    paint()
  }

  host?.keep(() => {
    paint()
    return dropping ? null : workOf()
  })
  host?.onSaved(() => {
    kept = true
    paint()
  })

  return {
    /**
     * Asks for the drafts to show with the conflict `stamp` (null: there is none to merge by lines).
     * With `drop`, the work on screen is given up first, and its draft with it.
     */
    find: async (stamp: string | null, drop: boolean): Promise<void> => {
      if (!host) return
      dropping = drop
      try {
        const found = await host.find(stamp)
        own = asWork(found.own)
        aside = asWork(found.aside)
      } catch {
        own = null
      } finally {
        dropping = false
      }
    },
    /** The merge to go on with for the conflict that is being opened. */
    resume: (): Merge | undefined => {
      kept = own !== null
      const merge = own?.merge
      own = null
      return merge
    },
    paint,
    aside: () => aside,
    /** Takes the other draft off the screen; the host still has it. */
    hideAside,
    dropAside: (): void => {
      void host?.dropAside()
      hideAside()
    },
  }
}
