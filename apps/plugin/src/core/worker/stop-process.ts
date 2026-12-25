// Stops a git command that ran out of time, together with everything it started. Ending git alone is not
// enough: `git pull` leaves its `git merge` running and a hook goes on, so a commit or a push would still
// happen after it was reported as failed.
import { execFile, type ChildProcess } from 'node:child_process'

/** How long git may take to deal with a hook that was ended, before it is ended itself. */
const HOOK_GRACE_MS = 2000
/** How long everything else may take to clean up after a polite request. */
const GROUP_GRACE_MS = 2000
/** How long the system may take to report processes that were ended by force. */
const FORCED_GRACE_MS = 1000

const isWindows = (): boolean => process.platform === 'win32'

/**
 * For spawn: gives the command a process group of its own, so that it can be stopped as a whole without
 * touching anything else. On Windows it would open a console window, and taskkill finds the tree there.
 */
export const ownGroup = (): { detached: boolean } => ({ detached: !isWindows() })

/** Resolves with what a program prints; '' when it is missing, fails or hangs. */
const output = (file: string, args: string[]): Promise<string> =>
  new Promise((resolve) =>
    execFile(file, args, { timeout: 1000, windowsHide: true }, (err, stdout) =>
      resolve(err ? '' : stdout),
    ),
  )

// "git", "git-remote-https", or a path that ends in one of them (macOS prints the path).
const IS_GIT = /(^|\/)git(-[\w-]*)?$/

/**
 * The processes below `root` that git started but that are not git: hooks, ssh, gpg, with everything
 * they started. `listing` has a line for each process: its id, its parent's id and its command.
 */
export const helpersBelow = (root: number, listing: string): number[] => {
  const children = new Map<number, { pid: number; name: string }[]>()
  for (const line of listing.split('\n')) {
    const [, pid, parent, name] = /^\s*(\d+)\s+(\d+)\s+(.*?)\s*$/.exec(line) ?? []
    if (!pid) continue
    const siblings = children.get(Number(parent)) ?? []
    children.set(Number(parent), [...siblings, { pid: Number(pid), name }])
  }
  const collect = (parent: number, inHelper: boolean): number[] =>
    (children.get(parent) ?? []).flatMap(({ pid, name }) => {
      const helper = inHelper || !IS_GIT.test(name)
      return [...(helper ? [pid] : []), ...collect(pid, helper)]
    })
  return collect(root, false)
}

/** Sends a signal to a process, or to the group -pid. That it has ended meanwhile is fine. */
const signal = (pid: number, name: 'SIGTERM' | 'SIGKILL'): void => {
  try {
    process.kill(pid, name)
  } catch {
    // Nothing left to stop.
  }
}

/**
 * Stops `proc`, started with `ownGroup`, and resolves when it is gone (`closed`) or cannot be stopped.
 *
 * Its hooks go first: git then takes the hook as failed and ends the way it does for any failing hook,
 * with its locks removed and a half-made merge marked as one. Only what is left after that is asked to
 * end, and in the last resort made to. Windows has no polite way to end a program without a window.
 */
export const stopTree = async (proc: ChildProcess, closed: Promise<void>): Promise<void> => {
  const { pid } = proc
  if (pid === undefined) return
  const closedWithin = (ms: number): Promise<boolean> =>
    new Promise((resolve) => {
      const clock = setTimeout(() => resolve(false), ms)
      void closed.then(() => {
        clearTimeout(clock)
        resolve(true)
      })
    })

  if (isWindows()) {
    await output('taskkill', ['/PID', String(pid), '/T', '/F'])
    await closedWithin(FORCED_GRACE_MS)
    return
  }
  const listing = await output('ps', ['-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'comm='])
  const helpers = helpersBelow(pid, listing)
  helpers.forEach((helper) => signal(helper, 'SIGTERM'))
  if (helpers.length > 0 && (await closedWithin(HOOK_GRACE_MS))) return
  signal(-pid, 'SIGTERM')
  if (await closedWithin(GROUP_GRACE_MS)) return
  signal(-pid, 'SIGKILL')
  await closedWithin(FORCED_GRACE_MS)
}
