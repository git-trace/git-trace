// Fetching all remotes and pulling. A pull reads from FETCH_HEAD what it has to merge, and a fetch writes
// what it got into the same file: side by side, the pull would merge the branches of the fetch as well. So
// a fetch leaves the file alone, and where git cannot do that, the two are kept apart. Fetches of one
// repository also take turns here, whoever asks for them.
import { GitError, runGit } from './git-runner.ts'
import { laneOf, stopHint, writeGit } from './git-write.ts'

type Turn = { repo: string; op: 'fetch' | 'pull'; since: number; over: Promise<void> }

const atWork = new Set<Turn>()

const newest = (repo: string, op: Turn['op']): Turn | undefined =>
  [...atWork].filter((turn) => turn.repo === repo && turn.op === op).at(-1)

const start = (repo: string, op: Turn['op'], work: Promise<string>): Promise<string> => {
  const end = (): void => void atWork.delete(turn)
  const turn: Turn = { repo, op, since: Date.now(), over: work.then(end, end) }
  atWork.add(turn)
  return work
}

/**
 * Whether git can fetch all remotes without writing FETCH_HEAD. It has the option since 2.29, but only
 * from 2.41 on it also reaches the fetches of the single remotes that `--all` starts.
 */
const leavesFetchHead = async (repo: string): Promise<boolean> => {
  const version = /(\d+)\.(\d+)/.exec(await runGit(repo, ['version']))
  const [major, minor] = (version ?? []).slice(1).map(Number)
  return major > 2 || (major === 2 && minor >= 41)
}

/** What the other one of the two is told, where git cannot keep them apart itself. */
const keptApart = (repo: string, running: Turn['op']): GitError => {
  const message =
    `A ${running} is still running in this repository, and Git before 2.41 could merge the wrong branch ` +
    `if both ran at once. ${running === 'fetch' ? 'Pull' : 'Fetch'} again when it has ended. `
  // `conflict` is one of the few codes that the host passes on to the panel as they are.
  return new GitError((message + stopHint(repo, laneOf(running))).trim(), { code: 'conflict' })
}

/**
 * How long a fetch at work holds back the next one: a connection that died may never end, so after that
 * the next one goes on beside it. For a fetch nobody asked for it takes longer: the one at work might be a
 * very large one, and nobody is waiting.
 */
const HOLDS_BACK_MS = { asked: 5 * 60_000, quiet: 3 * 3_600_000 }

const waitFor = async (turn: Turn, ms: number): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const tired = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
  })
  await Promise.race([turn.over, tired])
  clearTimeout(timer)
}

/**
 * Fetches all remotes once the fetch at work in the repository is over. A `quiet` one, which nobody asked
 * for, is left out instead when something is in its way, and resolves with null.
 */
export const fetchInTurn = async (
  repo: string,
  options: string[],
  quiet = false,
): Promise<string | null> => {
  const patience = quiet ? HOLDS_BACK_MS.quiet : HOLDS_BACK_MS.asked
  const leavesHead = await leavesFetchHead(repo)
  for (let turn = newest(repo, 'fetch'); turn; turn = newest(repo, 'fetch')) {
    const left = turn.since + patience - Date.now()
    if (left <= 0) break
    if (quiet) return null
    await waitFor(turn, left)
  }
  if (!leavesHead && newest(repo, 'pull')) {
    if (quiet) return null
    throw keptApart(repo, 'pull')
  }
  const apart = leavesHead ? ['--no-write-fetch-head'] : []
  const args = ['fetch', '--all', ...apart, ...options]
  return start(repo, 'fetch', writeGit(repo, args, { lane: 'fetch' }))
}

/** Pulls, beside a fetch if need be, or refuses where git could then mix up the two. */
export const pullBesideFetch = async (repo: string, args: string[]): Promise<string> => {
  if (!(await leavesFetchHead(repo)) && newest(repo, 'fetch')) throw keptApart(repo, 'fetch')
  return start(repo, 'pull', writeGit(repo, args))
}
