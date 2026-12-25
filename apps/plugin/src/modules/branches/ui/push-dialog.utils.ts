// The question the push dialog asks about a branch that tracks a remote branch of another name (one
// started from origin/main, say): push to a branch of its own name, or into the upstream. Pure.
import type { LocalBranch, PushTargets, PushTarget } from '#src/modules/branches/branches.types.ts'
import { plural } from '../../../core/ui/format.utils.ts'

export type TargetQuestion = {
  message: string
  choices: { value: PushTarget; label: string; hint: string }[]
  choice: PushTarget
}

/** True when the upstream is not "<remote>/<the branch's own name>". */
export const tracksOtherName = (branch: LocalBranch | undefined, remotes: string[]): boolean =>
  Boolean(branch?.upstream) && !remotes.some((r) => branch?.upstream === `${r}/${branch?.name}`)

export const targetQuestion = (branch: LocalBranch, targets: PushTargets): TargetQuestion => {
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
