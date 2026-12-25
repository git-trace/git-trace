// The safety of a force push. --force-with-lease alone trusts origin/<branch>, which the background
// fetch moves: a commit nobody here has seen would count as known and be overwritten. So the branch
// must also have contained, at some point of its reflog, what the remote has.
import { GitError, runGit } from '../../../core/worker/git-runner.ts'

/** For a push to the branch of the same name: git makes the reflog check itself, since 2.30. */
const FORCE_SAME_NAME = ['--force-with-lease', '--force-if-includes']

const TOO_OLD =
  'Force push needs Git 2.30 or newer: an older Git cannot tell whether the remote has commits ' +
  'you have not seen. Nothing was pushed. Update Git, or force push from a terminal.'

/** Says what is missing when git does not know the option; git stops there, before pushing. */
export const explainOldGit = (err: unknown): unknown =>
  /unknown option .force-if-includes/.test(String((err as Error)?.message))
    ? new GitError(TOO_OLD)
    : err

/** True when `branch` contains `tip` now, or did in any state its reflog remembers. */
const everContained = async (repo: string, branch: string, tip: string): Promise<boolean> => {
  const head = `refs/heads/${branch}`
  const entries = await runGit(repo, ['log', '--walk-reflogs', '--format=%H', head, '--'])
  const states = [head, ...new Set(entries.split('\n').filter(Boolean))]
  // What is reachable from the tip but from none of the states: nothing, when one contained it.
  const unseen = await runGit(repo, ['rev-list', '--max-count=1', '--ignore-missing', '--stdin'], {
    input: [tip, ...states.map((state) => `^${state}`)].join('\n') + '\n',
  })
  return unseen.trim() === ''
}

/**
 * The options that make a force push of `branch` safe. git's own check looks at the reflog of the local
 * branch called like the remote one, so for a remote branch of another name it would refuse every time:
 * there the check is made here, and the lease names the commit that was checked.
 */
export const forceFlags = async (
  repo: string,
  branch: string,
  to: { ref: string; name: string; seenAt: string },
): Promise<string[]> => {
  if (to.ref === `refs/heads/${branch}`) return FORCE_SAME_NAME
  const found = to.seenAt
    ? await runGit(repo, ['rev-parse', '--quiet', '--verify', to.seenAt], {
        okExitCodes: [0, 1, 128],
      })
    : ''
  const tip = found.trim()
  // Never fetched, or deleted on the remote: git refuses if the branch exists there after all.
  if (!tip) return ['--force-with-lease']
  if (!(await everContained(repo, branch, tip))) {
    throw new GitError(
      `${to.name} has commits that ${branch} never contained. ` +
        'Nothing was pushed: pull them first, or they would be lost.',
    )
  }
  return [`--force-with-lease=${to.ref}:${tip}`]
}
