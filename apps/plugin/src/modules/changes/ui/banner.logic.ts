// What the banner under the tabs says and offers, decided from the status alone.
import type { RepoStatus } from '#src/modules/changes/changes.types.ts'
import { plural } from '../../../core/ui/format.utils.ts'
import { OP_TITLES } from '../../../core/ui/ui.constants.ts'

export type BannerButton = { action: string; label: string; primary?: boolean }
export type BannerPlan = { text: string; buttons: BannerButton[]; warn: boolean }

const none: BannerPlan = { text: '', buttons: [], warn: false }

/** An empty text means the banner is hidden. */
export const planBanner = (status: RepoStatus | null, stashKept: boolean): BannerPlan => {
  const op = status?.inProgress ?? null
  const conflicts = (status?.files ?? []).filter((f) => f.kind === 'conflict').length
  const name = op ? OP_TITLES[op] : ''

  const main = ((): BannerPlan => {
    if (conflicts > 0) {
      const count = plural(conflicts, 'conflict')
      return {
        text: op ? `${name} in progress with ${count}.` : `${count} to resolve.`,
        buttons: [{ action: 'resolve', label: 'Resolve conflicts…', primary: true }],
        warn: true,
      }
    }
    const mergeAwaitingCommit = op === 'merge'
    if (mergeAwaitingCommit) {
      return {
        text: 'Merge in progress: all conflicts are resolved.',
        buttons: [{ action: 'commitMerge', label: 'Commit merge', primary: true }],
        warn: false,
      }
    }
    if (op) {
      return {
        text: `${name} paused: nothing is in conflict.`,
        buttons: [
          { action: 'continue', label: `Continue ${name}`, primary: true },
          { action: 'skip', label: op === 'am' ? 'Skip this patch' : 'Skip this commit' },
        ],
        warn: false,
      }
    }
    if (stashKept) {
      return {
        text: 'Conflicts resolved. The stash was kept.',
        buttons: [
          { action: 'dropStash', label: 'Drop stash' },
          { action: 'dismiss', label: 'Dismiss' },
        ],
        warn: false,
      }
    }
    return none
  })()

  if (!op) return main
  return { ...main, buttons: [...main.buttons, { action: 'abort', label: `Abort ${name}` }] }
}
