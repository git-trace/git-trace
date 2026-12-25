// What the push dialog says: where the push goes, or the question about a branch that tracks a remote
// branch of another name (one started from origin/main, say): its own name, or into the upstream. Pure.
import type {
  LocalBranch,
  PushPlan,
  PushTargets,
  PushTarget,
} from '#src/modules/branches/branches.types.ts'
import { plural } from '../../../core/ui/format.utils.ts'

export type TargetQuestion = {
  message: string
  choices: { value: PushTarget; label: string; hint: string }[]
  choice: PushTarget
}

/** Commits are counted against the upstream, so only a push there can say how many go out. */
export const planMessage = (
  branch: LocalBranch | undefined,
  { target, isNew, setsUpstream }: Extract<PushPlan, { question: null }>,
): string => {
  const upstream = branch?.upstream
  if (branch && target === upstream && !isNew) {
    const unpulled = branch.behind
      ? `\nThe remote has ${plural(branch.behind, 'commit')} you have not pulled.`
      : ''
    return `${plural(branch.ahead, 'commit')} to ${upstream}${unpulled}`
  }
  const where = `To ${target}${isNew ? ' (new)' : ''}`
  if (setsUpstream) return `${where}; the upstream branch is set.`
  return upstream && upstream !== target ? `${where}; the upstream stays ${upstream}.` : `${where}.`
}

export const targetQuestion = (
  branch: Pick<LocalBranch, 'name' | 'ahead' | 'behind'>,
  targets: PushTargets,
): TargetQuestion => {
  const { upstream, own } = targets
  const unpulled = branch.behind
    ? `; it has ${plural(branch.behind, 'commit')} you have not pulled`
    : ''
  return {
    message: `${branch.name} tracks ${upstream}, a branch with another name. Where should it go?`,
    choices: [
      {
        value: 'own',
        label: targets.ownExists ? own : `${own} (new)`,
        hint: targets.retracks
          ? `Its own branch, which becomes the upstream`
          : `Its own branch; the upstream stays ${upstream}`,
      },
      {
        value: 'upstream',
        label: upstream,
        hint: `The upstream: ${plural(branch.ahead, 'commit')} added straight to it${unpulled}`,
      },
    ],
    choice: targets.preferred,
  }
}
