// Small wrapper over runGit for the conflict readers: the trimmed text of one git call.
import { runGit } from '../../../core/worker/git-runner.ts'

type GitOptions = Parameters<typeof runGit>[2]

/** Output of `git <args>` in `repo` with surrounding whitespace removed. */
export const gitText = async (
  repo: string,
  args: string[],
  options?: GitOptions,
): Promise<string> => (await runGit(repo, args, options)).trim()
